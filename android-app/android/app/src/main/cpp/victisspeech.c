// JNI bridge between SpeechPlugin.java and whisper.cpp (the same bridge as Victis Sleep's). Runs entirely on the phone.
//
//   long   nativeLoadAsset(AssetManager, String name)    -> a context handle, or 0 if the model couldn't be loaded
//   String nativeTranscribe(long ctx, float[] pcm, int threads)   16 kHz mono samples in -1..1 -> the text
//   int    nativeProgress()                              0..100 for the transcription running now
//   void   nativeCancel()                                stops the running transcription early
//   void   nativeFree(long ctx)
#include <jni.h>
#include <stdatomic.h>
#include <stdlib.h>
#include <string.h>
#include <android/log.h>
#include <android/asset_manager.h>
#include <android/asset_manager_jni.h>
#include "whisper.h"

#define TAG "VictisSpeech"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, TAG, __VA_ARGS__)

static atomic_int g_progress = 0;
static atomic_int g_cancel = 0;

static void on_progress(struct whisper_context *ctx, struct whisper_state *state, int progress, void *user) {
    (void)ctx; (void)state; (void)user;
    atomic_store(&g_progress, progress);
}

static bool should_abort(void *user) {
    (void)user;
    return atomic_load(&g_cancel) != 0;
}

// The model is read straight out of the APK's assets, so it's never copied to a second file on the phone.
static size_t asset_read(void *ctx, void *output, size_t size) {
    int n = AAsset_read((AAsset *)ctx, output, size);
    return n > 0 ? (size_t)n : 0;
}
static bool asset_eof(void *ctx) {
    return AAsset_getRemainingLength64((AAsset *)ctx) <= 0;
}
static void asset_close(void *ctx) {
    AAsset_close((AAsset *)ctx);
}

// NewStringUTF takes Java's "modified UTF-8", not plain UTF-8, and aborts the app (with CheckJNI) on anything
// else. Whisper's text is bytes from its tokens, so a letter can be cut in half where two segments meet, and an
// emoji is a 4-byte sequence. This copies the valid letters, writes 4-byte ones as the surrogate pair Java
// expects, and drops broken bytes. `out` needs room for 2 * len + 1 bytes.
static void to_modified_utf8(const unsigned char *in, size_t len, char *out) {
    size_t i = 0, o = 0;
    while (i < len) {
        unsigned char c = in[i];
        if (c >= 0x01 && c <= 0x7F) { out[o++] = (char)c; i++; continue; }
        if (c >= 0xC2 && c <= 0xDF && i + 1 < len && (in[i + 1] & 0xC0) == 0x80) {
            out[o++] = (char)c; out[o++] = (char)in[i + 1]; i += 2; continue;
        }
        if (c >= 0xE0 && c <= 0xEF && i + 2 < len && (in[i + 1] & 0xC0) == 0x80 && (in[i + 2] & 0xC0) == 0x80
            && !(c == 0xE0 && in[i + 1] < 0xA0) && !(c == 0xED && in[i + 1] >= 0xA0)) {
            out[o++] = (char)c; out[o++] = (char)in[i + 1]; out[o++] = (char)in[i + 2]; i += 3; continue;
        }
        if (c >= 0xF0 && c <= 0xF4 && i + 3 < len && (in[i + 1] & 0xC0) == 0x80 && (in[i + 2] & 0xC0) == 0x80
            && (in[i + 3] & 0xC0) == 0x80 && !(c == 0xF0 && in[i + 1] < 0x90) && !(c == 0xF4 && in[i + 1] >= 0x90)) {
            unsigned long cp = ((unsigned long)(c & 0x07) << 18) | ((unsigned long)(in[i + 1] & 0x3F) << 12)
                | ((unsigned long)(in[i + 2] & 0x3F) << 6) | (unsigned long)(in[i + 3] & 0x3F);
            cp -= 0x10000;
            unsigned int half[2] = { 0xD800 + (unsigned int)(cp >> 10), 0xDC00 + (unsigned int)(cp & 0x3FF) };
            for (int h = 0; h < 2; h++) {
                out[o++] = (char)(0xE0 | (half[h] >> 12));
                out[o++] = (char)(0x80 | ((half[h] >> 6) & 0x3F));
                out[o++] = (char)(0x80 | (half[h] & 0x3F));
            }
            i += 4;
            continue;
        }
        i++; // a broken or stray byte: leave it out
    }
    out[o] = 0;
}

JNIEXPORT jlong JNICALL
Java_systems_victis_nutritionlife_SpeechPlugin_nativeLoadAsset(JNIEnv *env, jclass cls, jobject assets, jstring name) {
    (void)cls;
    AAssetManager *mgr = AAssetManager_fromJava(env, assets);
    const char *n = (*env)->GetStringUTFChars(env, name, NULL);
    AAsset *asset = mgr ? AAssetManager_open(mgr, n, AASSET_MODE_STREAMING) : NULL;
    (*env)->ReleaseStringUTFChars(env, name, n);
    if (!asset) {
        LOGI("model asset not found");
        return 0;
    }
    whisper_model_loader loader = { .context = asset, .read = asset_read, .eof = asset_eof, .close = asset_close };
    struct whisper_context_params cp = whisper_context_default_params();
    cp.use_gpu = false;
    struct whisper_context *ctx = whisper_init_with_params(&loader, cp);
    LOGI("model %s", ctx ? "loaded" : "failed to load");
    return (jlong)(intptr_t)ctx;
}

JNIEXPORT jstring JNICALL
Java_systems_victis_nutritionlife_SpeechPlugin_nativeTranscribe(JNIEnv *env, jclass cls, jlong handle, jfloatArray pcm, jint threads) {
    (void)cls;
    struct whisper_context *ctx = (struct whisper_context *)(intptr_t)handle;
    if (!ctx) return NULL;
    jsize n = (*env)->GetArrayLength(env, pcm);
    jfloat *samples = (*env)->GetFloatArrayElements(env, pcm, NULL);
    if (!samples) return NULL; // out of memory: the mic says nothing was heard

    struct whisper_full_params wp = whisper_full_default_params(WHISPER_SAMPLING_BEAM_SEARCH);
    wp.beam_search.beam_size = 3;
    wp.n_threads = threads > 0 ? threads : 4;
    wp.language = "en";
    wp.translate = false;
    wp.no_timestamps = true;
    wp.print_progress = false;
    wp.print_realtime = false;
    wp.print_special = false;
    wp.print_timestamps = false;
    wp.suppress_blank = true;
    wp.suppress_nst = true;
    wp.progress_callback = on_progress;
    wp.abort_callback = should_abort;

    atomic_store(&g_progress, 0);
    atomic_store(&g_cancel, 0);
    int rc = whisper_full(ctx, wp, samples, n);
    (*env)->ReleaseFloatArrayElements(env, pcm, samples, JNI_ABORT);
    if (rc != 0 || atomic_load(&g_cancel)) {
        LOGI("transcription stopped (rc %d)", rc);
        return NULL;
    }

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
    atomic_store(&g_progress, 100);
    char *safe = malloc(2 * len + 1);
    if (!safe) { free(out); return NULL; }
    to_modified_utf8((const unsigned char *)out, len, safe);
    free(out);
    jstring s = (*env)->NewStringUTF(env, safe);
    free(safe);
    return s;
}

JNIEXPORT jint JNICALL
Java_systems_victis_nutritionlife_SpeechPlugin_nativeProgress(JNIEnv *env, jclass cls) {
    (void)env; (void)cls;
    return atomic_load(&g_progress);
}

JNIEXPORT void JNICALL
Java_systems_victis_nutritionlife_SpeechPlugin_nativeCancel(JNIEnv *env, jclass cls) {
    (void)env; (void)cls;
    atomic_store(&g_cancel, 1);
}

JNIEXPORT void JNICALL
Java_systems_victis_nutritionlife_SpeechPlugin_nativeFree(JNIEnv *env, jclass cls, jlong handle) {
    (void)env; (void)cls;
    struct whisper_context *ctx = (struct whisper_context *)(intptr_t)handle;
    if (ctx) whisper_free(ctx);
}
