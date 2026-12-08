// Victis whisper engine for the browser: a small C front for whisper.cpp (MIT, ggml), built to WebAssembly by
// build-engine.sh. It runs in a web worker, on the device; nothing here reaches the internet. No ONNX Runtime, no Google
// code. The same kit in every Victis app that writes speech out in a browser (_kits/whisper-web).
//
//   void*  vw_init(const void *model, size_t len, int fa)  a ggml Whisper model already in memory -> a context, or 0
//                                                          fa: 1 = flash attention
//   char*  vw_transcribe(ctx, const float *pcm, int n,      16 kHz mono samples in -1..1 -> the text (UTF-8), or 0
//                        const char *lang, int beam,          lang "en"; beam 1 = greedy, more = beam search;
//                        const char *prompt, int actx)        prompt: words to expect (names), or 0;
//                                                             actx: encoder frames (0 = the full 1500, 30 s)
//   void   vw_free(void *ctx)
//
// While it works it calls Module.onProgress(percent) from inside the worker (see EM_JS below).
// Copyright Victis Systems. MIT licence, the same as whisper.cpp.
#include <emscripten.h>
#include <stdlib.h>
#include <string.h>
#include "whisper.h"

EM_JS(void, vw_report, (int percent), {
  if (Module.onProgress) Module.onProgress(percent);
});

static void on_progress(struct whisper_context *ctx, struct whisper_state *state, int progress, void *user) {
    (void)ctx; (void)state; (void)user;
    vw_report(progress);
}

static void quiet(enum ggml_log_level level, const char *text, void *user) {
    (void)level; (void)text; (void)user;
}

EMSCRIPTEN_KEEPALIVE
void *vw_init(const void *model, size_t len, int fa) {
    whisper_log_set(quiet, NULL);
    struct whisper_context_params cp = whisper_context_default_params();
    cp.use_gpu = false;
    cp.flash_attn = fa != 0;
    return whisper_init_from_buffer_with_params((void *)model, len, cp);
}

static char *g_text = NULL;

EMSCRIPTEN_KEEPALIVE
const char *vw_transcribe(void *handle, const float *pcm, int n, const char *lang, int beam, const char *prompt, int actx) {
    struct whisper_context *ctx = (struct whisper_context *)handle;
    if (!ctx || !pcm || n <= 0) return NULL;
    struct whisper_full_params wp = whisper_full_default_params(beam > 1 ? WHISPER_SAMPLING_BEAM_SEARCH : WHISPER_SAMPLING_GREEDY);
    if (beam > 1) wp.beam_search.beam_size = beam;
    wp.n_threads = 1; // no SharedArrayBuffer on these sites, so one thread
    wp.language = lang && *lang ? lang : "en";
    wp.translate = false;
    wp.no_timestamps = true;
    wp.print_progress = false;
    wp.print_realtime = false;
    wp.print_special = false;
    wp.print_timestamps = false;
    wp.suppress_blank = true;
    wp.suppress_nst = true;
    wp.initial_prompt = prompt && *prompt ? prompt : NULL;
    wp.audio_ctx = actx > 0 && actx < 1500 ? actx : 0;
    wp.progress_callback = on_progress;

    if (whisper_full(ctx, wp, pcm, n) != 0) return NULL;

    // Join the segments into one text, with single spaces.
    int segs = whisper_full_n_segments(ctx);
    size_t cap = 1024, len = 0;
    char *out = malloc(cap);
    if (!out) return NULL;
    out[0] = 0;
    for (int i = 0; i < segs; i++) {
        const char *t = whisper_full_get_segment_text(ctx, i);
        if (!t) continue;
        while (*t == ' ') t++;
        size_t tl = strlen(t);
        if (!tl) continue;
        if (len + tl + 2 > cap) {
            while (len + tl + 2 > cap) cap *= 2;
            char *grown = realloc(out, cap);
            if (!grown) { free(out); return NULL; }
            out = grown;
        }
        if (len) out[len++] = ' ';
        memcpy(out + len, t, tl);
        len += tl;
        out[len] = 0;
    }
    free(g_text);
    g_text = out;
    return out;
}

EMSCRIPTEN_KEEPALIVE
void vw_free(void *handle) {
    if (handle) whisper_free((struct whisper_context *)handle);
}
