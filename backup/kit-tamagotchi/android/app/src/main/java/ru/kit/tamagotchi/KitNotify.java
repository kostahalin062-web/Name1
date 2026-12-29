package ru.kit.tamagotchi;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;

import org.json.JSONObject;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Random;

/**
 * Уведомления, пока приложение закрыто.
 * Шкалы падают по тем же правилам, что и в index.html (10% за 3 часа, чистота — в 0,7 раза медленнее),
 * поэтому заранее известно, когда кот проголодается, заскучает, устанет или зарастёт шерстью.
 * Будим хозяина один раз — к самой первой беде, и ещё раз через сутки, если он так и не зашёл.
 * Ночью (23:00–9:00) не беспокоим.
 */
public class KitNotify extends BroadcastReceiver {
    private static final String CHANNEL = "kit";
    private static final double DECAY = 10.0 / (3 * 3600 * 1000);   // доля процента в миллисекунду
    private static final double ALERT = 20;                          // порог, % шкалы
    private static final long MIN_DELAY = 30 * 60 * 1000L;
    private static final long MISS_DELAY = 24 * 3600 * 1000L;

    static void schedule(Context c, String json) {
        SharedPreferences p = c.getSharedPreferences("kit", Context.MODE_PRIVATE);
        if (json != null) p.edit().putString("state", json).apply();
        else json = p.getString("state", null);
        if (json == null) return;
        try {
            JSONObject s = new JSONObject(json);
            long now = System.currentTimeMillis();
            long last = s.optLong("last", now);
            boolean sleeping = s.optBoolean("sleeping", false);
            String kind = null;
            double best = Double.MAX_VALUE;
            String[][] scales = {{"food", "1"}, {"mood", "1"}, {"clean", "0.7"}, {"energy", "1"}};
            for (String[] sc : scales) {
                if (sc[0].equals("energy") && sleeping) continue;   // во сне энергия растёт
                double v = s.optDouble(sc[0], 80);
                double ms = (v - ALERT) / (DECAY * Double.parseDouble(sc[1]));
                if (ms < best) { best = ms; kind = sc[0]; }
            }
            long when = last + (long) Math.max(0, best);
            when = quiet(Math.max(when, now + MIN_DELAY));
            AlarmManager am = c.getSystemService(AlarmManager.class);
            am.set(AlarmManager.RTC_WAKEUP, when, pending(c, 1, kind));
            am.set(AlarmManager.RTC_WAKEUP, quiet(now + MISS_DELAY), pending(c, 2, "miss"));
        } catch (Exception ignored) {
        }
    }

    static void cancelAll(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        am.cancel(pending(c, 1, null));
        am.cancel(pending(c, 2, null));
        c.getSystemService(NotificationManager.class).cancelAll();
    }

    /** Переносит время с ночи на 9 утра. */
    private static long quiet(long t) {
        Calendar cal = Calendar.getInstance();
        cal.setTimeInMillis(t);
        int h = cal.get(Calendar.HOUR_OF_DAY);
        if (h >= 23 || h < 9) {
            if (h >= 23) cal.add(Calendar.DAY_OF_MONTH, 1);
            cal.set(Calendar.HOUR_OF_DAY, 9);
            cal.set(Calendar.MINUTE, new Random().nextInt(30));
        }
        return cal.getTimeInMillis();
    }

    private static PendingIntent pending(Context c, int code, String kind) {
        Intent i = new Intent(c, KitNotify.class).setAction("ru.kit.tamagotchi.NOTIFY" + code);
        if (kind != null) i.putExtra("kind", kind);
        return PendingIntent.getBroadcast(c, code, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        if (Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) {   // после перезагрузки будильники стираются
            schedule(c, null);
            return;
        }
        String kind = intent.getStringExtra("kind");
        if (kind == null) return;
        String title, text, mood;
        switch (kind) {
            case "food":   title = "🙀 Миска пустая!";       text = "Кот орёт на всю квартиру. Зайди покормить"; mood = "meow"; break;
            case "mood":   title = "😾 Коту скучно";          text = "Он уже присматривается к дивану. Погладь его, пока не поздно"; mood = "offended"; break;
            case "clean":  title = "🧶 Шерсть повсюду";        text = "Кот линяет — пора вычесать"; mood = "grumpy"; break;
            case "energy": title = "🥱 Кот клюёт носом";       text = "Уложи его спать — он с ног валится"; mood = "sleepy"; break;
            default:       title = "👀 Кот соскучился";       text = "Тебя не было целый день. Он сидит у окна и ждёт"; mood = "window"; break;
        }
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Кот зовёт", NotificationManager.IMPORTANCE_DEFAULT));

        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent tap = PendingIntent.getActivity(c, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification.Builder b = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_paw)
                .setContentTitle(title)
                .setContentText(text)
                .setAutoCancel(true)
                .setContentIntent(tap);
        Bitmap photo = photo(c, mood);
        if (photo != null) {
            b.setLargeIcon(photo).setStyle(new Notification.BigPictureStyle().bigPicture(photo).bigLargeIcon((Bitmap) null));
        }
        try {
            nm.notify(kind.equals("miss") ? 2 : 1, b.build());
        } catch (SecurityException ignored) {   // уведомления запрещены
        }
    }

    /** Случайное фото нужного настроения из assets/web/img. */
    private static Bitmap photo(Context c, String mood) {
        try {
            List<String> files = new ArrayList<>();
            for (String f : c.getAssets().list("web/img")) if (f.startsWith("kit_" + mood + "_")) files.add(f);
            if (files.isEmpty()) return null;
            try (InputStream in = c.getAssets().open("web/img/" + files.get(new Random().nextInt(files.size())))) {
                return BitmapFactory.decodeStream(in);
            }
        } catch (Exception e) {
            return null;
        }
    }
}
