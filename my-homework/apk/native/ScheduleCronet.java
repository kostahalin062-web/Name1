package com.getcapacitor.myapp;

import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import org.chromium.net.CronetEngine;
import org.chromium.net.CronetException;
import org.chromium.net.CronetProvider;
import org.chromium.net.NetworkException;
import org.chromium.net.UrlRequest;
import org.chromium.net.UrlResponseInfo;

@CapacitorPlugin(name = "ScheduleCronet")
public class ScheduleCronet extends Plugin {
    private static final ScheduledExecutorService IO = Executors.newSingleThreadScheduledExecutor();
    private static CronetEngine engine;
    private Download active;

    private static CronetEngine engine(Context context) {
        if (engine == null) {
            for (CronetProvider p : CronetProvider.getAllProviders(context)) {
                if (CronetProvider.PROVIDER_NAME_APP_PACKAGED.equals(p.getName()) && p.isEnabled()) {
                    engine = p.createBuilder().enableHttp2(true).enableQuic(true).build();
                    break;
                }
            }
        }
        if (engine == null) throw new IllegalStateException();
        return engine;
    }

    private static boolean allowed(String address) {
        try {
            URI uri = URI.create(address);
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getUserInfo() == null &&
                (uri.getPort() == -1 || uri.getPort() == 443) &&
                ("www.asu.ru".equalsIgnoreCase(uri.getHost()) || "asu.ru".equalsIgnoreCase(uri.getHost()));
        } catch (RuntimeException e) { return false; }
    }

    @PluginMethod
    public void get(PluginCall call) {
        String address = call.getString("url", "");
        if (!allowed(address)) { call.reject("URL", "URL"); return; }
        Context context = getContext().getApplicationContext();
        IO.execute(() -> {
            if (active != null) active.stop("CANCELLED");
            Download job = new Download(call);
            active = job;
            try {
                job.request = engine(context).newUrlRequestBuilder(address, job, IO)
                    .disableCache().addHeader("Accept", "text/calendar, application/octet-stream;q=0.9, */*;q=0.5")
                    .build();
                job.request.start();
                job.deadline = IO.schedule(() -> job.stop("TIMEOUT"), 12, TimeUnit.SECONDS);
            } catch (RuntimeException | LinkageError e) { job.stop("UNAVAILABLE"); }
        });
    }

    @Override protected void handleOnDestroy() {
        IO.execute(() -> { if (active != null) active.stop("CANCELLED"); });
    }

    private final class Download extends UrlRequest.Callback {
        final PluginCall call;
        final ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        UrlRequest request;
        ScheduledFuture<?> deadline;
        int redirects;

        Download(PluginCall call) { this.call = call; }

        boolean finish() {
            if (active != this) return false;
            active = null;
            if (deadline != null) deadline.cancel(false);
            return true;
        }

        void stop(String code) {
            if (!finish()) return;
            if (request != null) request.cancel();
            call.reject(code, code);
        }

        @Override public void onRedirectReceived(UrlRequest r, UrlResponseInfo info, String url) {
            if (!allowed(url) || ++redirects > 4) stop("REDIRECT");
            else r.followRedirect();
        }

        @Override public void onResponseStarted(UrlRequest r, UrlResponseInfo info) {
            if (info.getHttpStatusCode() >= 300) {
                onSucceeded(r, info);
                r.cancel();
            } else r.read(ByteBuffer.allocateDirect(16384));
        }

        @Override public void onReadCompleted(UrlRequest r, UrlResponseInfo info, ByteBuffer buffer) {
            buffer.flip();
            if (bytes.size() + buffer.remaining() > 4194304) { stop("TOO_LARGE"); return; }
            byte[] chunk = new byte[buffer.remaining()];
            buffer.get(chunk);
            bytes.write(chunk, 0, chunk.length);
            buffer.clear();
            r.read(buffer);
        }

        @Override public void onSucceeded(UrlRequest r, UrlResponseInfo info) {
            if (!finish()) return;
            JSObject result = new JSObject();
            result.put("status", info.getHttpStatusCode());
            result.put("protocol", info.getNegotiatedProtocol());
            result.put("data", new String(bytes.toByteArray(), StandardCharsets.UTF_8));
            call.resolve(result);
        }

        @Override public void onFailed(UrlRequest r, UrlResponseInfo info, CronetException e) {
            if (e instanceof NetworkException) {
                NetworkException n = (NetworkException)e;
                stop("NET_" + n.getErrorCode() + "_" + n.getCronetInternalErrorCode());
            } else stop("NETWORK");
        }
    }
}
