package ru.para.budilnik;

import android.content.Context;
import org.chromium.net.CronetEngine;
import org.chromium.net.CronetProvider;
import org.chromium.net.NetworkException;
import java.io.*;
import java.net.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.regex.*;
import javax.net.ssl.SSLException;

final class Timetable {
    private static CronetEngine engine;
    private static final Pattern GROUP = Pattern.compile(
        "(?i)^https?://(?:www\\.)?asu\\.ru/(timetable/students/(?:\\d+/)*(\\d+))/?(?:[?#].*)?$");
    static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd.MM.yyyy");
    final LocalDate monday, sunday;
    final String url;
    final boolean group;

    static String normalize(String input) {
        String s = input.trim();
        if (s.isEmpty() || s.equals(Store.DEFAULT_URL)) return Store.ASU_URL;
        if (!s.contains("://")) s = "https://" + s;
        Matcher m = GROUP.matcher(s);
        if (m.matches()) return "https://www.asu.ru/" + m.group(1) + "/?file=" + m.group(2) + ".ics";
        URI u = URI.create(s);
        if (!"https".equalsIgnoreCase(u.getScheme()) || u.getHost() == null || u.getUserInfo() != null)
            throw new IllegalArgumentException("Нужна ссылка HTTPS на расписание");
        return s;
    }

    Timetable(String input, LocalDate today) {
        String link = normalize(input);
        monday = today.with(DayOfWeek.MONDAY);
        sunday = monday.plusDays(20);
        group = GROUP.matcher(link).matches();
        String dates = monday.format(DateTimeFormatter.BASIC_ISO_DATE) + "-" +
                sunday.format(DateTimeFormatter.BASIC_ISO_DATE);
        url = group ? link.replace("?file=", "?date=" + dates + "&file=") : link;
    }

    private static synchronized CronetEngine cronet(Context context) throws IOException {
        if (engine == null) {
            for (CronetProvider p : CronetProvider.getAllProviders(context.getApplicationContext())) {
                if (CronetProvider.PROVIDER_NAME_APP_PACKAGED.equals(p.getName()) && p.isEnabled()) {
                    engine = p.createBuilder().enableHttp2(true).enableQuic(true).build();
                    break;
                }
            }
        }
        if (engine == null) throw new IOException("Cronet");
        return engine;
    }

    static String error(Throwable e) {
        if (e instanceof NetworkException) return "Cronet " + ((NetworkException)e).getCronetInternalErrorCode();
        if (e instanceof UnknownHostException) return "DNS · адрес недоступен";
        if (e instanceof SocketTimeoutException) return "Истекло время ожидания";
        if (e instanceof SSLException) return "Ошибка TLS";
        if (e instanceof SocketException) return "Соединение прервано";
        return "Не удалось получить данные";
    }

    interface Transport { String fetch(boolean useCronet, StringBuilder log) throws IOException; }

    private String fetch(Context c, boolean useCronet, StringBuilder log) throws IOException {
        URL target = new URL(url);
        for (int i = 0; i <= 4; i++) {
            HttpURLConnection con = (HttpURLConnection)(useCronet ? cronet(c).openConnection(target) : target.openConnection());
            try {
                con.setConnectTimeout(10000);
                con.setReadTimeout(12000);
                con.setUseCaches(false);
                con.setInstanceFollowRedirects(false);
                con.setRequestProperty("Accept", "text/calendar, application/octet-stream;q=0.9, */*;q=0.5");
                int code = con.getResponseCode();
                log.append(" · HTTP ").append(code);
                if (code >= 300 && code < 400 && con.getHeaderField("Location") != null) {
                    target = new URL(target, con.getHeaderField("Location"));
                    if (!target.getProtocol().equals("https") || target.getUserInfo() != null ||
                        (group && !target.getHost().matches("(?i)(www\\.)?asu\\.ru"))) return null;
                    continue;
                }
                if (code != 200) return null;
                try (InputStream in = con.getInputStream()) { return Schedule.readAll(in); }
            } finally { con.disconnect(); }
        }
        return null;
    }

    String retrieve(Transport transport, StringBuilder log) {
        for (int i = group ? 0 : 1; i < 2; i++) {
            long start = System.nanoTime();
            log.append(i == 0 ? "\nCronet" : "\nAndroid HTTP");
            try {
                return transport.fetch(i == 0, log);
            } catch (IOException | RuntimeException | LinkageError e) {
                log.append(" · ").append(error(e));
                if (e instanceof SSLException || Thread.currentThread().isInterrupted()) break;
            } finally {
                log.append(" · ").append((System.nanoTime() - start) / 1000000).append(" мс");
            }
        }
        return null;
    }

    Schedule sync(Context c, Store store, String original, long previous) {
        StringBuilder log = new StringBuilder(LocalDateTime.now().format(DateTimeFormatter.ofPattern("dd.MM.yyyy · HH:mm")));
        if (group) log.append("\n").append(monday.format(DATE)).append(" — ").append(sunday.format(DATE));
        String text = retrieve((nativeNet, out) -> fetch(c, nativeNet, out), log);
        synchronized (Schedule.class) {
            if (!original.equals(store.url()) || previous != store.lastUpdate()) return null;
            if (text != null) {
                try {
                    Schedule parsed = Schedule.parse(text);
                    if (group) parsed.limit(monday, sunday);
                    log.append("\nICS · Занятий: ").append(parsed.count);
                    if (parsed.isEmpty() && parsed.cancelled == 0) {
                        store.report(log + "\nНет занятий. Сохранённая копия оставлена.");
                        return Schedule.loadLocal(c);
                    }
                    if (group) text = text.trim().replace("BEGIN:VCALENDAR", "BEGIN:VCALENDAR\r\nX-ALARM-MONDAY:" + monday);
                    Schedule.saveCache(c, text);
                    store.setLastUpdate(System.currentTimeMillis());
                    store.report(log.toString());
                    return parsed;
                } catch (IllegalArgumentException ex) {
                    log.append("\n").append(text.trim().startsWith("<") ? "Получен HTML вместо ICS" : "Повреждённый или неполный ICS");
                } catch (IOException ex) { log.append("\nНе удалось сохранить файл"); }
            }
            store.report(log + "\nСохранённое расписание не изменено.");
            return null;
        }
    }
}