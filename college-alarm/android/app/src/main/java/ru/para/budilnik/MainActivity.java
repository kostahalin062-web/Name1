package ru.para.budilnik;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.AlertDialog;
import android.app.TimePickerDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    /** From the evening notification: set the alarms for this day (yyyy-MM-dd) right away. */
    static final String EXTRA_AUTO_SET = "autoSet";

    private static final int REQ_NOTIF = 1;
    private static final int REQ_SET = 3;
    private static final String[] DOW_FULL = {"Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"};
    private static final String[] MONTHS = {"января", "февраля", "марта", "апреля", "мая", "июня",
            "июля", "августа", "сентября", "октября", "ноября", "декабря"};

    private final ExecutorService bg = Executors.newSingleThreadExecutor();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Store store;
    private Ui ui;
    private Schedule schedule;

    /** Day the alarms are for (today or tomorrow — the Clock app can ring only within 24 hours). */
    private LocalDate day;
    /** Alarm window, in minutes from the start of {@link #day} (may be negative = the evening before). */
    private int fromMin = 5 * 60, toMin = 5 * 60 + 30;
    private boolean loading;
    private boolean fromSettings;

    // handing alarms to the Clock app one by one
    private final ArrayDeque<LocalDateTime> pending = new ArrayDeque<>();
    private Store.Series pendingSeries;
    private String pendingLabel;
    private int pendingTotal;
    private boolean waitingClock;
    private long launchedAt;

    // dynamic parts
    private LinearLayout warnings, hint, seriesList;
    private Button fromBtn, toBtn, setBtn;
    private TextView intervalLabel, statusLine, scheduleInfo;
    private SeekBar intervalBar;
    private Switch showerSwitch;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        store = new Store(this);
        theme = store.theme();
        ui = new Ui(this);
        schedule = Schedule.loadLocal(this);
        day = pickDay();
        applyHint();
        setContentView(build());
        render();
        refreshSchedule();
        Reminder.schedule(this);
        handleIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (warnings == null) return;
        if (fromSettings) {
            fromSettings = false;
            schedule = Schedule.loadLocal(this);
            if (theme != store.theme()) { recreate(); return; }
            day = pickDay();
            applyHint();
        }
        LocalDate d = pickDay();
        if (!manual && !d.equals(day) && pending.isEmpty()) {
            day = d;
            applyHint();
        }
        render();
        handler.postDelayed(checkDay, 60000);
        if (!LocalDate.now().equals(refreshedDay)) {
            day = pickDay();
            applyHint();
            refreshSchedule();
        }
        // The Clock app did not report back (e.g. the user left it) — go on with the next alarm.
        if (waitingClock && SystemClock.elapsedRealtime() - launchedAt > 1500) {
            waitingClock = false;
            handler.postDelayed(this::launchNext, 400);
        }
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        bg.shutdownNow();
        super.onDestroy();
    }

    // ---------- time helpers ----------

    private static long epoch(LocalDateTime t) { return t.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(); }

    private static LocalDateTime fromEpoch(long ms) { return LocalDateTime.ofInstant(Instant.ofEpochMilli(ms), ZoneId.systemDefault()); }

    private static String hm(LocalDateTime t) { return Plan.hm(t); }


    static String dur(int min) {
        if (min % 60 == 0) return (min / 60) + " ч";
        if (min < 60) return min + " мин";
        return (min / 60) + " ч " + (min % 60) + " мин";
    }

    static String prettyDay(LocalDate d) {
        LocalDate today = LocalDate.now();
        String base = d.getDayOfMonth() + " " + MONTHS[d.getMonthValue() - 1];
        if (d.equals(today)) return "Сегодня, " + base;
        if (d.equals(today.plusDays(1))) return "Завтра, " + base;
        return DOW_FULL[d.getDayOfWeek().getValue() - 1] + ", " + base;
    }

    private LocalDateTime wakeFor(LocalDate d) { return Plan.wakeFor(schedule, store, d); }

    private boolean manual;
    private boolean updatingSwitch;
    private boolean earlier() { return store.earlier(day.toString()); }
    private final Runnable checkDay = new Runnable() {
        public void run() {
            if (!LocalDate.now().equals(refreshedDay) && pendingSeries == null) {
                day = pickDay();
                applyHint();
                refreshSchedule();
            }
            if (pendingSeries == null) renderWindow();
            handler.postDelayed(this, 60000);
        }
    };

    @Override protected void onPause() {
        handler.removeCallbacks(checkDay);
        super.onPause();
    }

    private int theme;
    private TextView dateLine, subjectLine, placeLine, lessonTime, note, clockCount;
    private Button reset;
    private LinearLayout chips;
    private LocalDate refreshedDay;

    @Override protected void attachBaseContext(android.content.Context base) {
        super.attachBaseContext(Ui.themed(base));
    }

    private LocalDate pickDay() {
        return Plan.tomorrow(LocalDate.now());
    }

    private void applyHint() {
        manual = store.manualFor(day.toString());
        if (!manual && store.nap()) store.nap(false);
        LocalDateTime[] range = Plan.draft(schedule, store, day);
        int shift = earlier() ? 60 : 0;
        fromMin = (int)Duration.between(day.atStartOfDay(), range[0]).toMinutes() + shift;
        toMin = (int)Duration.between(day.atStartOfDay(), range[1]).toMinutes() + shift;
    }

    private LocalDateTime[] window() {
        LocalDateTime[] range = Alarms.range(day, fromMin, toMin, earlier());
        if (manual || !schedule.firstByDay.containsKey(day))
            return Alarms.manualWindow(day, fromMin, toMin, earlier(), LocalDateTime.now());
        return range;
    }

    private View build() {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(ui.bg);
        LinearLayout root = ui.column();
        root.setPadding(0, ui.dp(8), 0, ui.dp(24));
        scroll.addView(root);
        LinearLayout header = ui.row();
        header.setPadding(ui.dp(19), ui.dp(4), ui.dp(14), 0);
        header.addView(ui.text("Будильник на пары", 22, ui.text, true), ui.weight(1, 0));
        header.addView(ui.action(R.drawable.ic_gear, "Настройки", v -> {
            fromSettings = true;
            startActivity(new Intent(this, SettingsActivity.class));
        }));
        root.addView(header);
        hint = ui.card();
        hint.setBackground(ui.round(ui.accentSoft, 22));
        LinearLayout top = ui.row();
        dateLine = ui.text("", 14, ui.accent, true);
        ui.mark(dateLine, R.drawable.ic_calendar, 18);
        top.addView(dateLine, ui.weight(1, 0));
        top.addView(ui.action(R.drawable.ic_sync, "Обновить расписание", v -> refreshSchedule()));
        hint.addView(top);
        LinearLayout lesson = ui.row();
        lessonTime = ui.text("", 23, ui.text, true);
        lesson.addView(lessonTime);
        LinearLayout details = ui.column();
        subjectLine = ui.text("", 15, ui.text, true);
        placeLine = ui.text("", 13, ui.muted, false);
        details.addView(subjectLine);
        details.addView(placeLine, ui.full(3));
        lesson.addView(details, ui.weight(1, 0));
        hint.addView(lesson, ui.full(5));
        scheduleInfo = ui.text("", 12, ui.muted, false);
        hint.addView(scheduleInfo, ui.full(6));
        root.addView(hint);

        LinearLayout panel = ui.card();
        LinearLayout shift = ui.row();
        LinearLayout label = ui.column();
        label.addView(ui.text("+60 минут", 17, ui.text, true));
        label.addView(ui.text("Вся серия на час раньше", 13, ui.muted, false));
        shift.addView(label, ui.weight(1, 0));
        showerSwitch = new Switch(this);
        showerSwitch.setContentDescription("+60 минут");
        showerSwitch.setChecked(earlier());
        showerSwitch.setMinHeight(ui.dp(46));
        showerSwitch.setSwitchMinWidth(ui.dp(48));
        shift.addView(showerSwitch);
        shift.setOnClickListener(v -> showerSwitch.toggle());
        showerSwitch.setOnCheckedChangeListener((b, on) -> {
            if (updatingSwitch) return;
            if (manual && store.nap()) store.napEarlier(on);
            else store.setShower(on);
            renderWindow();
        });
        panel.addView(shift);
        LinearLayout modes = ui.row();
        reset = ui.button("По паре", false, v -> {
            store.manual("", 0, 0);
            day = pickDay();
            applyHint();
            render();
        });
        modes.addView(reset, ui.weight(1, 0));
        Button nap = ui.button("Дневной сон", false, v -> {
            int start = LocalDateTime.now().toLocalTime().toSecondOfDay() / 60 + 30;
            store.nap(true);
            store.napEarlier(false);
            fromMin = start;
            toMin = fromMin + store.intervalMin();
            manual = true;
            store.manual(day.toString(), fromMin, toMin);
            renderWindow();
        });
        modes.addView(nap, ui.weight(1, 6));
        panel.addView(modes, ui.full(8));
        LinearLayout fields = ui.row();
        fromBtn = timeField("Первый", true, fields);
        toBtn = timeField("Последний", false, fields);
        panel.addView(fields, ui.full(12));
        LinearLayout interval = ui.row();
        interval.addView(ui.text("Интервал", 15, ui.text, true), ui.weight(1, 0));
        intervalLabel = ui.text("", 15, ui.accent, true);
        interval.addView(intervalLabel);
        panel.addView(interval, ui.full(16));
        intervalBar = new SeekBar(this);
        intervalBar.setContentDescription("Интервал в минутах");
        intervalBar.setMax(9);
        intervalBar.setMinHeight(ui.dp(40));
        intervalBar.setProgress(store.intervalMin()-1);
        intervalBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar bar, int n, boolean user) {
                if (user) { store.setIntervalMin(n+1); renderWindow(); }
            }
            public void onStartTrackingTouch(SeekBar bar) {}
            public void onStopTrackingTouch(SeekBar bar) {}
        });
        panel.addView(intervalBar, ui.full(0));
        LinearLayout line = ui.row();
        clockCount = ui.text("", 15, ui.text, true);
        ui.mark(clockCount, R.drawable.ic_alarm, 18);
        line.addView(clockCount, ui.weight(1, 0));

        panel.addView(line, ui.full(0));
        chips = ui.column();
        panel.addView(chips, ui.full(3));
        note = ui.text("", 13, ui.muted, false);
        panel.addView(note, ui.full(10));
        setBtn = ui.button("Поставить будильники", true, v -> setAlarms());
        setBtn.setMinHeight(ui.dp(54));
        setBtn.setTextSize(16);
        panel.addView(setBtn, ui.full(12));
        root.addView(panel);
        LinearLayout existing = ui.card();
        LinearLayout row = ui.row();
        TextView title = ui.text("Установленные", 16, ui.text, true);
        ui.mark(title, R.drawable.ic_clock, 19);
        row.addView(title, ui.weight(1, 0));
        row.addView(ui.button("Часы", false, v -> {
            if (!Alarms.openClock(this)) toast("Не удалось открыть «Часы»");
        }));
        existing.addView(row);
        statusLine = ui.text("", 14, ui.muted, false);
        existing.addView(statusLine, ui.full(5));
        seriesList = ui.column();
        existing.addView(seriesList);
        root.addView(existing);
        warnings = ui.column();
        root.addView(warnings);
        root.setAlpha(0f);
        root.animate().alpha(1).setDuration(210).start();
        return scroll;
    }

    private Button timeField(String name, boolean first, LinearLayout row) {
        LinearLayout field = ui.column();
        field.addView(ui.text(name, 14, ui.muted, false));
        Button button = ui.button("", false, v -> pickTime(first));
        button.setTextSize(23);
        button.setCompoundDrawables(null, null, ui.icon(R.drawable.ic_edit, ui.accent, 16), null);
        field.addView(button, ui.full(6));
        row.addView(field, ui.weight(1, first ? 0 : 10));
        return button;
    }

    private void render() {
        renderHeader();
        renderWindow();
        renderSeries();
        renderWarnings();
    }

    private void renderHeader() {
        Schedule.Lesson lesson = schedule.firstByDay.get(day);
        dateLine.setText(prettyDay(day));
        lessonTime.setText(lesson == null ? "" : hm(LocalDateTime.of(day, lesson.start)));
        lessonTime.setVisibility(lesson == null ? View.GONE : View.VISIBLE);
        ((LinearLayout.LayoutParams)((View)subjectLine.getParent()).getLayoutParams()).leftMargin =
                lesson == null ? 0 : ui.dp(12);
        subjectLine.setText(lesson == null ? "Пар нет" : lesson.subject);
        placeLine.setText(lesson == null ? "Будильники можно поставить вручную" :
                "Первая пара" + (lesson.room.isEmpty() ? "" : "  ·  Ауд. " + lesson.room));
        String status = loading ? "Обновляем расписание…" :
                store.report().contains("не изменено") ? "Нет обновлений · см. диагностику в настройках" :
                store.report().contains("копия оставлена") ? "Нет занятий · показана копия" : "";
        scheduleInfo.setText(status);
        scheduleInfo.setVisibility(status.isEmpty() ? View.GONE : View.VISIBLE);
    }

    private void renderWindow() {
        updatingSwitch = true;
        showerSwitch.setChecked(earlier());
        updatingSwitch = false;
        LocalDateTime[] w = window();
        fromBtn.setText(hm(w[0]));
        toBtn.setText(hm(w[1]));
        fromBtn.setContentDescription("Первый будильник " + hm(w[0]));
        toBtn.setContentDescription("Последний будильник " + hm(w[1]));
        reset.setText(schedule.firstByDay.containsKey(day) ? "По паре" : "Сбросить");
        reset.setEnabled(manual);
        reset.setAlpha(manual ? 1f : .6f);
        intervalLabel.setText(store.intervalMin() + " мин");
        List<LocalDateTime> times = Alarms.series(w, store.intervalMin());
        clockCount.setText(count(times.size()));
        chips.removeAllViews();
        int columns = Math.max(2, Math.min(5, (getResources().getConfiguration().screenWidthDp-62) /
                (int)(68 * getResources().getConfiguration().fontScale)));
        LinearLayout row = null;
        for (int i = 0; i < Math.min(times.size(), 24); i++) {
            if (i % columns == 0) {
                row = ui.row();
                chips.addView(row, ui.full(5));
            }
            TextView time = ui.text(hm(times.get(i)), 14, ui.text, false);
            time.setGravity(Gravity.CENTER);
            time.setPadding(0, ui.dp(6), 0, ui.dp(6));
            time.setBackground(ui.round(ui.bg, 10));
            row.addView(time, ui.weight(1, i % columns == 0 ? 0 : 5));
        }
        while (row != null && row.getChildCount() < columns) row.addView(new View(this), ui.weight(1, 5));
        if (times.size() > 24) chips.addView(ui.button("Все времена · " + times.size(), false, v -> {
            String[] labels = new String[times.size()];
            for (int i=0; i<times.size(); i++) labels[i] = prettyDay(times.get(i).toLocalDate()) + " · " + hm(times.get(i));
            new AlertDialog.Builder(this).setTitle("Серия").setItems(labels, null).setPositiveButton("Закрыть", null).show();
        }), ui.full(6));
        chips.setAlpha(.65f);
        chips.animate().alpha(1f).setDuration(160).start();
        String days = (manual ? "Вручную · " : "") + prettyDay(w[0].toLocalDate());
        if (!w[0].toLocalDate().equals(w[1].toLocalDate())) days += " → " + prettyDay(w[1].toLocalDate());
        if (w[1].isAfter(LocalDateTime.now().plusHours(24))) {
            LocalDateTime available = w[1].minusDays(1);
            days = "Можно поставить с " + available.getDayOfMonth() + " " +
                    MONTHS[available.getMonthValue()-1] + ", " + hm(available);
        }
        else if (!w[1].isAfter(LocalDateTime.now())) days += " · Время прошло. Отключите +60 минут или измените время";
        else if (!w[0].isAfter(LocalDateTime.now())) days += " · Прошедшие сигналы пропускаются";
        note.setText(days);
        renderSetButton();
    }

    private void renderSetButton() {
        boolean busy = waitingClock || !pending.isEmpty() || pendingSeries != null;
        setBtn.setEnabled(!busy);
        setBtn.setText(busy ? "Отправляю в «Часы»…" : "Поставить будильники");
    }

    static String count(int n) {
        int m10 = n % 10, m100 = n % 100;
        String w = (m10 == 1 && m100 != 11) ? "будильник" : (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) ? "будильника" : "будильников";
        return n + " " + w;
    }

    private void renderSeries() {
        seriesList.removeAllViews();
        store.dropFinished(System.currentTimeMillis());
        AlarmManager am = getSystemService(AlarmManager.class);
        AlarmManager.AlarmClockInfo next = am == null ? null : am.getNextAlarmClock();
        if (next == null) {
            statusLine.setText("В «Часах» нет включённых будильников.");
        } else {
            LocalDateTime t = fromEpoch(next.getTriggerTime());
            statusLine.setText("Ближайший будильник в «Часах»: " + prettyDay(t.toLocalDate()).toLowerCase(Locale.ROOT) + " в " + hm(t));
        }
        for (Store.Series s : store.series()) {
            LocalDate d;
            try { d = LocalDate.parse(s.dateKey); } catch (RuntimeException e) { continue; } // old test entries
            LinearLayout info = ui.column();
            info.setPadding(0, ui.dp(10), 0, 0);
            info.addView(ui.text(prettyDay(d), 15, ui.text, true));
            info.addView(ui.text(hm(fromEpoch(s.start)) + " → " + hm(fromEpoch(s.lastTime()))
                    + " · каждые " + s.interval + " мин · " + count(s.count()), 14, ui.text, false));
            if (s.label != null && !s.label.isEmpty()) info.addView(ui.text(s.label, 12, ui.muted, false));
            seriesList.addView(info);
        }
    }

    private void renderWarnings() {
        warnings.removeAllViews();
        if (!Alarms.hasClock(this)) {
            warn("Не нашёл системное приложение «Часы» — без него будильники не поставить.", null, null);
        }
        if (store.reminderOn() && Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            warn("Разреши уведомления — вечером напомню поставить будильники на завтра.", "Разрешить",
                    () -> requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF));
        }
    }

    private void warn(String msg, String action, Runnable r) {
        LinearLayout c = ui.card();
        c.setBackground(ui.round(ui.dark ? 0xFF3A2E14 : 0xFFFFF4DB, 16));
        c.addView(ui.text(msg, 14, ui.text, false));
        if (action != null) {
            Button b = ui.button(action, true, v -> r.run());
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-2, -2);
            lp.topMargin = ui.dp(8);
            c.addView(b, lp);
        }
        warnings.addView(c);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        renderWarnings();
    }

    // ---------- actions ----------

    private void handleIntent(Intent i) {
        if (i == null) return;
        String date = i.getStringExtra(EXTRA_AUTO_SET);
        if (date == null) return;
        i.removeExtra(EXTRA_AUTO_SET);
        Reminder.cancelNotification(this);
        LocalDate d;
        try { d = LocalDate.parse(date); } catch (RuntimeException e) { return; }
        if (!schedule.firstByDay.containsKey(d) || !d.equals(pickDay())) {
            toast("Проверьте время в расписании");
            return;
        }
        day = d;
        store.manual("",0,0);
        applyHint();
        render();
        setAlarms();
    }

    private void pickTime(boolean from) {
        int cur = (from ? fromMin : toMin) - (earlier() ? 60 : 0);
        int m = ((cur % 1440) + 1440) % 1440;
        new TimePickerDialog(this, (v, h, min) -> {
            int val = h * 60 + min + (earlier() ? 60 : 0);
            if (from) fromMin = val; else toMin = val;
            manual = true;
            store.manual(day.toString(), fromMin, toMin);
            renderWindow();
        }, m / 60, m % 60, true).show();
    }

    private static List<LocalDateTime> settable(List<LocalDateTime> all) {
        LocalDateTime now = LocalDateTime.now();
        List<LocalDateTime> ok = new ArrayList<>();
        for (LocalDateTime t : all) if (Alarms.settable(t, now)) ok.add(t);
        return ok;
    }

    private void setAlarms() {
        if (!pending.isEmpty() || waitingClock || pendingSeries != null) return;
        if (!Alarms.hasClock(this)) { toast("Не нашёл приложение «Часы»"); return; }
        LocalDateTime[] win = window();
        if (win[1].isAfter(LocalDateTime.now().plusHours(24))) {
            toast("«Часы» принимают только ближайшие 24 часа. Выберите время вручную или дождитесь вечера накануне.");
            return;
        }
        List<LocalDateTime> ok = settable(Alarms.series(win, store.intervalMin()));
        if (ok.isEmpty()) {
            toast("Это время уже прошло");
            return;
        }
        Store.Series old = store.overlapping(epoch(ok.get(0)), epoch(ok.get(ok.size() - 1)));
        if (old != null) {
            new AlertDialog.Builder(this)
                    .setTitle("Уже поставлено")
                    .setMessage("На " + prettyDay(fromEpoch(old.start).toLocalDate()).toLowerCase(Locale.ROOT) + " уже стоят будильники "
                            + hm(fromEpoch(old.start)) + "–" + hm(fromEpoch(old.lastTime()))
                            + ". Новые добавятся к ним — лишние потом удали в «Часах».")
                    .setPositiveButton("Поставить", (d, w) -> start(ok))
                    .setNeutralButton("Открыть «Часы»", (d, w) -> Alarms.openClock(this))
                    .setNegativeButton("Отмена", null)
                    .show();
            return;
        }
        if (ok.size() > 20) {
            new AlertDialog.Builder(this).setTitle(count(ok.size())).setMessage("Отправить всю серию в «Часы»?").setPositiveButton("Поставить", (d,w) -> start(ok)).setNegativeButton("Отмена", null).show();
        } else start(ok);
    }

    private void start(List<LocalDateTime> times) {
        LocalDateTime last = times.get(times.size() - 1);
        LocalDate d = last.toLocalDate();
        // Lesson text only when the series ends shortly before the "get up by" time of a lesson
        // (that lesson may be the next day, if the alarms ring the evening before).
        LocalDate lessonDay = d;
        LocalDateTime wake = wakeFor(d);
        if (wake == null || last.isAfter(wake)) {
            lessonDay = d.plusDays(1);
            wake = wakeFor(lessonDay);
        }
        boolean beforeLesson = !manual && wake != null && !last.isAfter(wake) && Duration.between(last, wake).toMinutes() < 60;
        if (!beforeLesson) lessonDay = d;
        Store.Series s = new Store.Series();
        s.id = lessonDay + "-" + System.nanoTime();
        s.dateKey = lessonDay.toString();
        s.start = epoch(times.get(0));
        s.end = epoch(last);
        s.exactEnd = true;
        s.interval = store.intervalMin();
        s.label = beforeLesson ? Plan.labelFor(schedule, lessonDay) : "Будильник";
        pendingSeries = s;
        pendingLabel = s.label;
        pending.clear();
        pending.addAll(times);
        pendingTotal = times.size();
        launchNext();
    }

    /** Hands the next alarm to the Clock app; continues when the Clock returns. */
    private void launchNext() {
        if (isFinishing() || isDestroyed()) return;
        LocalDateTime t = pending.poll();
        if (t == null) {
            finishSetting();
            return;
        }
        try {
            waitingClock = true;
            launchedAt = SystemClock.elapsedRealtime();
            startActivityForResult(Alarms.setIntent(t, pendingLabel), REQ_SET);
        } catch (ActivityNotFoundException | SecurityException e) {
            waitingClock = false;
            pending.clear();
            pendingSeries = null;
            toast("«Часы» не принимают будильники от других приложений");
        }
        renderSetButton();
    }

    private void finishSetting() {
        waitingClock = false;
        if (pendingSeries == null) return;
        store.putSeries(pendingSeries);
        LocalDateTime a = fromEpoch(pendingSeries.start), b = fromEpoch(pendingSeries.end);
        toast("Готово: " + count(pendingTotal) + " в «Часах», " + hm(a) + "–" + hm(b));
        pendingSeries = null;
        render();
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != REQ_SET || !waitingClock) return;
        waitingClock = false;
        // A short pause so the Clock app finishes saving before the next request.
        handler.postDelayed(this::launchNext, 600);
    }

    private void refreshSchedule() {
        if (loading) return;
        refreshedDay = LocalDate.now();
        loading = true;
        renderHeader();
        bg.execute(() -> {
            Schedule.download(this, store);
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                loading = false;
                schedule = Schedule.loadLocal(this);
                if (!manual && pendingSeries == null) {
                    day = pickDay();
                    applyHint();
                }
                render();
            });
        });
    }

    private void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_LONG).show(); }
}
