package ru.para.budilnik;

import android.app.Activity;
import android.app.TimePickerDialog;
import android.content.Intent;
import android.os.Bundle;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.io.InputStream;
import java.time.LocalDateTime;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Settings, opened by the ⚙ button on the main screen. */
public class SettingsActivity extends Activity {
    private static final int REQ_FILE = 2;

    private final ExecutorService bg = Executors.newSingleThreadExecutor();
    private Store store;
    private Ui ui;
    private Button reminderTime;
    private TextView totalLine;
    private boolean loading;
    private TextView report;

    @Override protected void attachBaseContext(android.content.Context base) {
        super.attachBaseContext(Ui.themed(base));
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        store = new Store(this);
        ui = new Ui(this);
        setContentView(build());
        renderTotal();
    }

    @Override
    protected void onDestroy() {
        bg.shutdownNow();
        super.onDestroy();
    }

    private String diagnostics() {
        long last = store.lastUpdate();
        return store.report() + (last == 0 ? "" : "\nПоследнее сохранение · " +
                java.time.Instant.ofEpochMilli(last).atZone(java.time.ZoneId.systemDefault())
                        .format(java.time.format.DateTimeFormatter.ofPattern("dd.MM, HH:mm")));
    }

    private View build() {
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(ui.bg);
        LinearLayout root = ui.column();
        root.setPadding(0, 0, 0, ui.dp(32));
        scroll.addView(root);

        LinearLayout header = ui.row();
        header.setPadding(ui.dp(15), ui.dp(14), ui.dp(20), 0);
        header.addView(ui.action(R.drawable.ic_back, "Назад", v -> finish()));
        header.addView(ui.text("Настройки", 22, ui.text, true), ui.weight(1, 12));
        root.addView(header);
        LinearLayout colors = ui.card();
        colors.addView(ui.title("Тема"));
        LinearLayout choices = ui.row();
        String[] names = {"Система", "Светлая", "Тёмная"};
        for (int i=0; i<3; i++) {
            int mode = i;
            Button choice = ui.button(names[i], store.theme()==mode, v -> {
                if (store.theme()!=mode) { store.theme(mode); recreate(); }
            });
            choice.setPadding(ui.dp(3),0,ui.dp(3),0);
            choice.setTextSize(13);
            choices.addView(choice, ui.weight(1,i==0?0:4));
        }
        colors.addView(choices);
        root.addView(colors);

        // how early to get up
        LinearLayout prep = ui.card();
        prep.addView(ui.title("Во сколько вставать"));
        prep.addView(numberRow("Дорога до пары, мин", store.roadMin(), store::setRoadMin));
        prep.addView(numberRow("Утренние сборы, мин", store.morningMin(), store::setMorningMin));
        totalLine = ui.text("", 13, ui.muted, false);
        prep.addView(totalLine, ui.full(6));
        root.addView(prep);

        // evening reminder
        LinearLayout rem = ui.card();
        rem.addView(ui.title("Напоминание вечером"));
        Switch on = new Switch(this);
        on.setText("Предлагать поставить будильники на завтра");
        on.setTextColor(ui.text);
        on.setTextSize(15);
        on.setChecked(store.reminderOn());
        rem.addView(on, ui.full(0));
        LinearLayout r = ui.row();
        r.addView(ui.text("Во сколько", 15, ui.text, false), ui.weight(1, 0));
        reminderTime = ui.button(hm(store.reminderMin()), false, v -> pickReminderTime());
        r.addView(reminderTime);
        rem.addView(r, ui.full(8));
        reminderTime.setEnabled(store.reminderOn());
        on.setOnCheckedChangeListener((b, v) -> {
            store.setReminderOn(v);
            reminderTime.setEnabled(v);
            Reminder.schedule(this);
        });
        rem.addView(ui.text("Системные «Часы» ставят будильник только на ближайшие 24 часа, поэтому вечером "
                + "придёт уведомление — нажми «Поставить», и будильники на завтра встанут сами. "
                + "Если на завтра пар нет или будильники уже стоят, уведомления не будет.", 12, ui.muted, false), ui.full(8));
        rem.addView(ui.button("Показать, как выглядит", false, v -> {
            if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 4);
                return;
            }
            Reminder.show(this, java.time.LocalDate.now().plusDays(1),
                    "Завтра пара в 08:00 — поставить будильники?", "Так будет выглядеть напоминание.");
            toast("Уведомление отправлено");
        }), ui.full(8));
        root.addView(rem);

        // timetable
        LinearLayout sch = ui.card();
        sch.addView(ui.title("Расписание"));
        sch.addView(ui.text("Страница группы АлтГУ или ссылка ICS", 13, ui.muted, false));
        EditText url = new EditText(this);
        url.setText(store.url());
        url.setTextSize(13);
        url.setTextColor(ui.text);
        url.setSingleLine(false);
        url.setMaxLines(3);
        url.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        url.addTextChangedListener(watcher(s -> store.setUrl(s.trim().isEmpty() ? Store.ASU_URL : s.trim())));
        sch.addView(url);
        sch.addView(ui.text("Текущая неделя и две следующие. Без сети доступна последняя копия.", 13, ui.muted, false), ui.full(6));
        sch.addView(ui.button("Обновить расписание", false, v -> {
            try {
                String link = Timetable.normalize(url.getText().toString());
                url.setText(link);
                refreshSchedule();
            } catch (IllegalArgumentException ex) { url.setError("Нужна ссылка HTTPS"); }
        }), ui.full(12));
        sch.addView(ui.title("Диагностика загрузки"), ui.full(14));
        report = ui.text(diagnostics(), 14, ui.muted, false);
        sch.addView(report);
        sch.addView(ui.button("Загрузить файл .ics вручную", false, v -> {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            try { startActivityForResult(i, REQ_FILE); } catch (RuntimeException e) { toast("Не нашёл менеджер файлов"); }
        }), ui.full(8));
        root.addView(sch, 2);

        // check
        LinearLayout chk = ui.card();
        chk.addView(ui.title("Проверка"));
        chk.addView(ui.button("Поставить пробный будильник через 2 минуты", false, v -> testAlarm()), ui.full(0));
        chk.addView(ui.text("Будильник появится в «Часах». После проверки его можно удалить там.", 12, ui.muted, false), ui.full(6));
        root.addView(chk);

        return scroll;
    }

    private static String hm(int minutes) {
        int m = ((minutes % 1440) + 1440) % 1440;
        return String.format(Locale.ROOT, "%02d:%02d", m / 60, m % 60);
    }

    private void renderTotal() {
        totalLine.setText("Вставать за " + MainActivity.dur(store.prepMin()) + " до первой пары"
                + (store.shower() ? " (+60 минут)" : "") + ".");
    }

    private void pickReminderTime() {
        int m = store.reminderMin();
        new TimePickerDialog(this, (v, h, min) -> {
            store.setReminderMin(h * 60 + min);
            reminderTime.setText(hm(store.reminderMin()));
            Reminder.schedule(this);
        }, m / 60, m % 60, true).show();
    }

    private void testAlarm() {
        LocalDateTime t = Alarms.trial(LocalDateTime.now());
        try {
            startActivity(Alarms.setIntent(t, "Проверка будильника"));
            toast("Будильник на " + Plan.hm(t) + " отправлен в «Часы»");
        } catch (RuntimeException e) {
            toast("Не нашёл приложение «Часы»");
        }
    }

    private interface IntSink { void put(int v); }

    private interface StrSink { void put(String v); }

    private TextWatcher watcher(StrSink sink) {
        return new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void onTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void afterTextChanged(Editable e) { sink.put(e.toString()); }
        };
    }

    private View numberRow(String label, int value, IntSink sink) {
        LinearLayout r = ui.row();
        r.addView(ui.text(label, 15, ui.text, false), ui.weight(1, 0));
        EditText e = new EditText(this);
        e.setInputType(InputType.TYPE_CLASS_NUMBER);
        e.setText(String.valueOf(value));
        e.setTextColor(ui.text);
        e.setGravity(Gravity.END);
        e.setMinWidth(ui.dp(72));
        e.addTextChangedListener(watcher(s -> {
            try {
                int v = Integer.parseInt(s.trim());
                if (v < 0 || v > 600) return;
                sink.put(v);
                renderTotal();
            } catch (NumberFormatException ignored) { }
        }));
        r.addView(e);
        return r;
    }

    private void refreshSchedule() {
        if (loading) return;
        loading = true;
        report.setText("Обновляю расписание…");
        bg.execute(() -> {
            Schedule s = Schedule.download(this, store);
            runOnUiThread(() -> {
                loading = false;
                if (isFinishing() || isDestroyed()) return;
                report.setText(diagnostics());
                toast(s != null ? "Расписание обновлено" : "Не удалось скачать — использую сохранённую копию");
            });
        });
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != REQ_FILE || result != RESULT_OK || data == null || data.getData() == null) return;
        try (InputStream in = getContentResolver().openInputStream(data.getData())) {
            Schedule s = in == null ? null : Schedule.importText(this, store, Schedule.readAll(in));
            report.setText(diagnostics());
            toast(s == null ? "Это не файл расписания .ics" : store.report());
        } catch (Exception e) {
            toast("Не удалось прочитать файл");
        }
    }

    private void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_LONG).show(); }
}
