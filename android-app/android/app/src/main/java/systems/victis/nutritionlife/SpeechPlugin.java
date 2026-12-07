package systems.victis.nutritionlife;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.widget.Toast;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

/**
 * Voice entry for the mic button, using the phone's own on-device speech
 * recognition (Android 12 and newer). Audio never leaves the phone: if the
 * phone has no on-device recogniser, the mic says so instead of falling back
 * to an online service. The page's own speech code is unchanged;
 * victis-android.js points it here.
 */
@CapacitorPlugin(
    name = "VictisSpeech",
    permissions = { @Permission(strings = { Manifest.permission.RECORD_AUDIO }, alias = "microphone") }
)
public class SpeechPlugin extends Plugin {

    private SpeechRecognizer recognizer;

    private boolean onDeviceAvailable() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("available", onDeviceAvailable());
        call.resolve(ret);
    }

    @PluginMethod
    public void listen(PluginCall call) {
        if (!onDeviceAvailable()) {
            getBridge().executeOnMainThread(() ->
                Toast.makeText(getContext(), R.string.speech_unavailable, Toast.LENGTH_LONG).show()
            );
            call.reject("On-device speech recognition isn't available on this phone", "unavailable");
            return;
        }
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "onMicPermission");
            return;
        }
        startListening(call);
    }

    @PermissionCallback
    private void onMicPermission(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            startListening(call);
        } else {
            call.reject("Microphone permission denied", "not-allowed");
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            if (recognizer != null) {
                recognizer.stopListening();
            }
            call.resolve();
        });
    }

    private void startListening(PluginCall call) {
        final String lang = call.getString("lang", "en-US");
        getBridge().executeOnMainThread(() -> {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
                call.reject("On-device speech recognition isn't available on this phone", "unavailable");
                return;
            }
            destroyRecognizer();
            recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
            recognizer.setRecognitionListener(new RecognitionListener() {
                private boolean done = false;

                @Override
                public void onResults(Bundle results) {
                    if (done) return;
                    done = true;
                    ArrayList<String> texts = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    JSObject ret = new JSObject();
                    JSArray arr = new JSArray();
                    if (texts != null) {
                        for (String t : texts) arr.put(t);
                    }
                    ret.put("results", arr);
                    call.resolve(ret);
                    destroyRecognizer();
                }

                @Override
                public void onError(int error) {
                    if (done) return;
                    done = true;
                    String code = error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                        ? "no-speech"
                        : error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ? "not-allowed" : "aborted";
                    call.reject("Speech recognition error " + error, code);
                    destroyRecognizer();
                }

                @Override public void onReadyForSpeech(Bundle params) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onPartialResults(Bundle partialResults) {}
                @Override public void onEvent(int eventType, Bundle params) {}
            });
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
            intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            recognizer.startListening(intent);
        });
    }

    private void destroyRecognizer() {
        if (recognizer != null) {
            recognizer.destroy();
            recognizer = null;
        }
    }

    @Override
    protected void handleOnDestroy() {
        destroyRecognizer();
        super.handleOnDestroy();
    }
}
