package systems.victis.nutritionlife;

import android.Manifest;
import android.content.pm.ApplicationInfo;
import android.content.res.AssetManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.util.Log;
import android.view.WindowManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Voice entry for the mic button, entirely on the phone, with no Google.
 *
 * Records 16 kHz mono audio from the microphone and runs Whisper (OpenAI's model, MIT; whisper.cpp, built from
 * source in src/main/cpp) over it. The model ships inside the app (assets/models), so nothing is downloaded and no
 * audio or text ever leaves the phone. It never uses Android's SpeechRecognizer, which on most phones is Google's.
 * The recording is kept only in memory and dropped once it's written down.
 *
 * Methods for the page (victis-android.js wraps them as window.VictisSpeechRecognition): isAvailable, listen
 * (resolves { results: [text] } once the person has spoken and gone quiet; rejects with code "no-speech" if they
 * never speak) and stop (ends the listening now and writes down what was said). The same Whisper code as Victis Sleep.
 */
@CapacitorPlugin(
    name = "VictisSpeech",
    permissions = { @Permission(strings = { Manifest.permission.RECORD_AUDIO }, alias = "microphone") }
)
public class SpeechPlugin extends Plugin {

    private static final String TAG = "VictisSpeech";
    static final String MODEL_ASSET = "models/ggml-base.en-q5_1.bin";
    private static final int RATE = 16000;
    /** A spoken entry is short; listening stops by itself at 30 seconds. */
    private static final int MAX_SECONDS = 30;
    /** Stop after this much quiet once the person has talked, or this long if they never do. */
    private static final double QUIET_STOP = 1.5, WAIT_FOR_SPEECH = 8.0, MIN_LOUD = 0.05, LOUD_CAP = 0.25;
    /** A recording that never got above a murmur is empty: Whisper would invent words ("you") for silence. */
    private static final float SILENCE = 0.03f;

    static {
        System.loadLibrary("victisspeech");
    }

    static native long nativeLoadAsset(AssetManager assets, String name);
    static native String nativeTranscribe(long ctx, float[] pcm, int threads);
    static native void nativeCancel();
    static native void nativeFree(long ctx);

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Object lock = new Object();
    private volatile long ctx = 0;

    private AudioRecord recorder;
    private Thread recordThread;
    private volatile boolean recording = false;
    private volatile boolean busy = false;
    private volatile boolean heardSpeech = false;
    private volatile float peak = 0f;
    private short[] samples = new short[RATE * MAX_SECONDS];
    private int count = 0;
    private PluginCall pending;

    @Override
    public void load() {
        // Debug builds only: if the emulator test put voice-test.wav (16 kHz mono 16-bit) in the app's files folder,
        // write it down once at start and log the text, so the silent emulator can check Whisper end to end.
        if (debuggable()) {
            final File f = new File(getContext().getFilesDir(), "voice-test.wav");
            if (f.isFile()) {
                worker.execute(() -> {
                    float[] pcm = readWav(f);
                    long c = ensureModel();
                    String text = (pcm == null || c == 0) ? null : nativeTranscribe(c, pcm, threads());
                    Log.i(TAG, "voice test: " + (text == null ? "(failed)" : cleanText(text)));
                });
            }
        }
    }

    private boolean debuggable() {
        return (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("available", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void listen(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "onMicPermission");
            return;
        }
        begin(call);
    }

    @PermissionCallback
    private void onMicPermission(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            begin(call);
        } else {
            call.reject("Microphone permission denied", "not-allowed");
        }
    }

    private void screenOn(boolean on) {
        if (getActivity() == null) return;
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    private void begin(PluginCall call) {
        synchronized (lock) {
            if (recording || busy) {
                call.reject("Already listening.", "aborted");
                return;
            }
            int min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            try {
                recorder = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT, Math.max(min, RATE));
            } catch (SecurityException e) {
                call.reject("Microphone permission denied", "not-allowed");
                return;
            }
            if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
                recorder.release();
                recorder = null;
                call.reject("The microphone is busy or unavailable.", "audio-capture");
                return;
            }
            count = 0;
            peak = 0f;
            heardSpeech = false;
            pending = call;
            recording = true;
            busy = true;
            recorder.startRecording();
            recordThread = new Thread(this::readLoop, "VictisSpeechRecord");
            recordThread.start();
        }
        screenOn(true);
        worker.execute(this::ensureModel); // loads the model while the person talks
    }

    /** Reads the microphone, keeps what was heard, and ends by itself once the person has gone quiet. */
    private void readLoop() {
        short[] buf = new short[RATE / 10];
        double t = 0, floor = Double.POSITIVE_INFINITY, winT = 0, winSum = 0, spoke = 0, quiet = 0;
        java.util.ArrayDeque<double[]> win = new java.util.ArrayDeque<>();
        boolean nothing = false;
        while (recording) {
            AudioRecord r = recorder;
            int n = r == null ? -1 : r.read(buf, 0, buf.length);
            if (n <= 0) {
                if (n == AudioRecord.ERROR_DEAD_OBJECT || r == null) break;
                try {
                    Thread.sleep(20);
                } catch (InterruptedException e) {
                    break;
                }
                continue;
            }
            long sum = 0;
            synchronized (lock) {
                int take = Math.min(n, samples.length - count);
                System.arraycopy(buf, 0, samples, count, take);
                count += take;
            }
            for (int i = 0; i < n; i++) sum += (long) buf[i] * buf[i];
            float level = (float) Math.min(1.0, Math.sqrt(sum / (double) n) / 32768.0 * 6.0);
            if (level > peak) peak = level;
            // The same quiet watch as the browser version: the floor is the quietest one-second stretch so far.
            double dt = n / (double) RATE;
            t += dt;
            win.addLast(new double[] { dt, level });
            winT += dt;
            winSum += dt * level;
            while (win.size() > 1 && winT - win.peekFirst()[0] >= 1) {
                double[] old = win.removeFirst();
                winT -= old[0];
                winSum -= old[0] * old[1];
            }
            if (winT >= 1) floor = Math.min(floor, winSum / winT);
            double est = Double.isInfinite(floor) ? winSum / winT : floor;
            boolean loud = level > Math.max(MIN_LOUD, Math.min(est * 2.5, LOUD_CAP));
            if (loud) {
                spoke += dt;
                quiet = 0;
                if (spoke >= 0.3) heardSpeech = true;
            } else {
                quiet += dt;
            }
            if (heardSpeech && quiet >= QUIET_STOP) break;
            if (!heardSpeech && t >= WAIT_FOR_SPEECH) {
                nothing = true;
                break;
            }
            if (count >= samples.length) break;
        }
        final boolean saidNothing = nothing;
        worker.execute(() -> finish(saidNothing));
    }

    /** Stops the microphone and writes down what was said for the waiting listen call. */
    private void finish(boolean saidNothing) {
        final PluginCall call;
        final float[] pcm;
        synchronized (lock) {
            call = pending;
            pending = null;
            if (call == null) return;
            recording = false;
            releaseRecorder();
            boolean empty = saidNothing || peak < SILENCE || count < RATE / 2;
            int n = empty ? 0 : count;
            pcm = new float[n];
            for (int i = 0; i < n; i++) pcm[i] = samples[i] / 32768.0f;
            count = 0;
        }
        screenOn(false);
        try {
            if (pcm.length == 0) {
                call.reject("No speech was heard.", "no-speech");
                return;
            }
            long c = ensureModel();
            if (c == 0) {
                call.reject("The speech model couldn't be loaded on this phone.", "audio-capture");
                return;
            }
            long t0 = System.currentTimeMillis();
            String text = nativeTranscribe(c, pcm, threads());
            Log.i(TAG, "wrote down " + Math.round(pcm.length / (double) RATE) + " s of audio in " + (System.currentTimeMillis() - t0) + " ms");
            String clean = text == null ? "" : cleanText(text);
            if (clean.isEmpty()) {
                call.reject("No speech was heard.", "no-speech");
                return;
            }
            JSObject ret = new JSObject();
            JSArray arr = new JSArray();
            arr.put(clean);
            ret.put("results", arr);
            call.resolve(ret);
        } finally {
            busy = false;
        }
    }

    private void releaseRecorder() {
        Thread th = recordThread;
        recordThread = null;
        if (th != null && th != Thread.currentThread()) {
            try {
                th.join(1000);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
        }
        if (recorder != null) {
            try {
                recorder.stop();
            } catch (IllegalStateException ignored) {
            }
            recorder.release();
            recorder = null;
        }
    }

    /** Ends the listening now; the waiting listen call gets what was said so far. */
    @PluginMethod
    public void stop(PluginCall call) {
        recording = false; // readLoop ends and hands over to finish()
        call.resolve();
    }

    private static int threads() {
        return Math.max(2, Math.min(6, Runtime.getRuntime().availableProcessors() - 2));
    }

    /**
     * Whisper marks silence and noises like "[BLANK_AUDIO]" or "(music)"; those aren't part of what was said. A
     * single full stop at the end is dropped too, since the text goes into a box (a food or a search), not a sentence.
     */
    static String cleanText(String text) {
        String s = text.replaceAll("\\[[^\\]]*\\]", " ").replaceAll("\\((?:[a-z ]+)\\)", " ").replaceAll("\\s+", " ").trim();
        if (s.endsWith(".") && !s.endsWith("..")) s = s.substring(0, s.length() - 1).trim();
        return s;
    }

    /** A 16 kHz mono 16-bit WAV's samples (after the 44-byte header) in -1..1, or null. */
    private static float[] readWav(File f) {
        try (InputStream in = new FileInputStream(f)) {
            byte[] all = new byte[(int) f.length()];
            int read = 0;
            while (read < all.length) {
                int n = in.read(all, read, all.length - read);
                if (n < 0) break;
                read += n;
            }
            int n = Math.max(0, (read - 44) / 2);
            float[] out = new float[n];
            for (int i = 0; i < n; i++) out[i] = ((short) ((all[44 + 2 * i] & 0xff) | (all[44 + 2 * i + 1] << 8))) / 32768.0f;
            return out;
        } catch (Exception e) {
            return null;
        }
    }

    private long ensureModel() {
        if (ctx == 0) {
            long t0 = System.currentTimeMillis();
            ctx = nativeLoadAsset(getContext().getAssets(), MODEL_ASSET);
            Log.i(TAG, "model load " + (ctx != 0 ? "ok" : "failed") + " in " + (System.currentTimeMillis() - t0) + " ms");
        }
        return ctx;
    }

    @Override
    protected void handleOnDestroy() {
        recording = false;
        nativeCancel();
        worker.execute(() -> {
            if (ctx != 0) {
                nativeFree(ctx);
                ctx = 0;
            }
        });
        worker.shutdown();
        super.handleOnDestroy();
    }
}
