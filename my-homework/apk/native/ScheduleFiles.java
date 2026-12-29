package com.getcapacitor.myapp;

import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "ScheduleFiles")
public class ScheduleFiles extends Plugin {
    private static final int LIMIT = 4 * 1024 * 1024;
    private final ExecutorService reads = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void download(PluginCall call) {
        Uri url = Uri.parse(call.getString("url", ""));
        if (!"https".equals(url.getScheme()) || url.getHost() == null || url.getUserInfo() != null) {
            call.reject("HTTPS required");
            return;
        }
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, url)
                .addCategory(Intent.CATEGORY_BROWSABLE));
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("Browser unavailable");
        }
    }

    // BridgeActivity sends both the launch intent and subsequent singleTask intents here.
    @Override protected void handleOnNewIntent(Intent intent) {
        Uri file;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) file = intent.getData();
        else if (Intent.ACTION_SEND.equals(intent.getAction())) {
            Object value = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            file = value instanceof Uri ? (Uri) value : null;
        } else return;
        if (file == null || !"content".equals(file.getScheme()) ||
            (intent.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0) {
            notifyListeners("calendar", new JSObject().put("error", "access"), true);
            return;
        }
        reads.execute(() -> readCalendar(file));
    }

    private void readCalendar(Uri file) {
        JSObject result = new JSObject();
        try (InputStream input = getContext().getContentResolver().openInputStream(file);
             ByteArrayOutputStream data = new ByteArrayOutputStream()) {
            if (input == null) throw new IOException();
            byte[] buf = new byte[8192];
            int n;
            while ((n = input.read(buf)) != -1) {
                if (data.size() + n > LIMIT) throw new IOException();
                data.write(buf, 0, n);
            }
            result.put("text", new String(data.toByteArray(), StandardCharsets.UTF_8));
        } catch (IOException | RuntimeException e) {
            result.put("error", "read");
        }
        notifyListeners("calendar", result, true);
    }

    @Override protected void handleOnDestroy() {
        reads.shutdownNow();
    }
}
