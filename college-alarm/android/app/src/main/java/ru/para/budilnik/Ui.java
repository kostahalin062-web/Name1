package ru.para.budilnik;

import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Small helpers for building the screens in code. */
final class Ui {
    final Context c;
    final boolean dark;
    final int bg, card, text, muted, accent, accentSoft, danger, onAccent;

    static Context themed(Context base) {
        int mode = new Store(base).theme();
        if (mode == 0) return base;
        Configuration config = new Configuration(base.getResources().getConfiguration());
        config.uiMode = (config.uiMode & ~Configuration.UI_MODE_NIGHT_MASK) |
                (mode == 2 ? Configuration.UI_MODE_NIGHT_YES : Configuration.UI_MODE_NIGHT_NO);
        return base.createConfigurationContext(config);
    }

    android.graphics.drawable.Drawable icon(int res, int color, int size) {
        android.graphics.drawable.Drawable d = c.getDrawable(res).mutate();
        d.setTint(color);
        d.setBounds(0, 0, dp(size), dp(size));
        return d;
    }

    void mark(TextView t, int res, int size) {
        t.setCompoundDrawables(icon(res, t.getCurrentTextColor(), size), null, null, null);
        t.setCompoundDrawablePadding(dp(7));
        t.setGravity(Gravity.CENTER_VERTICAL);
    }

    View action(int res, String label, View.OnClickListener listen) {
        android.widget.ImageButton b = new android.widget.ImageButton(c);
        b.setImageDrawable(icon(res, text, 23));
        b.setContentDescription(label);
        b.setBackground(round(card, 24));
        b.setLayoutParams(new LinearLayout.LayoutParams(dp(46), dp(46)));
        b.setOnClickListener(v -> {
            if (res == R.drawable.ic_sync) v.animate().rotationBy(360).setDuration(320).start();
            listen.onClick(v);
        });
        return b;
    }

    Ui(Context c) {
        this.c = c;
        dark = (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        bg = dark ? 0xFF0C1321 : 0xFFF2F5FB;
        card = dark ? 0xFF171F30 : 0xFFFFFFFF;
        text = dark ? 0xFFF1F5FF : 0xFF14213B;
        muted = dark ? 0xFFABBAD1 : 0xFF54637B;
        accent = dark ? 0xFF9BBEFF : 0xFF2456D4;
        accentSoft = dark ? 0xFF233B62 : 0xFFE7EFFF;
        danger = dark ? 0xFFFFACAC : 0xFFAC2626;
        onAccent = 0xFFFFFFFF;
        android.view.Window w = ((android.app.Activity)c).getWindow();
        w.setStatusBarColor(bg);
        w.setNavigationBarColor(bg);
        w.getDecorView().setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
    }

    int dp(float v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, c.getResources().getDisplayMetrics());
    }

    GradientDrawable round(int color, float radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(dp(radiusDp));
        return d;
    }

    LinearLayout column() {
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.VERTICAL);
        return l;
    }

    LinearLayout row() {
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.HORIZONTAL);
        l.setGravity(Gravity.CENTER_VERTICAL);
        return l;
    }

    LinearLayout card() {
        LinearLayout l = column();
        l.setBackground(round(card, 22));
        l.setPadding(dp(16), dp(14), dp(16), dp(16));

        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.setMargins(dp(16), dp(12), dp(16), 0);
        l.setLayoutParams(lp);
        return l;
    }

    TextView text(CharSequence s, float sp, int color, boolean bold) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    TextView title(CharSequence s) {
        TextView t = text(s, 17, text, true);
        t.setPadding(0, 0, 0, dp(8));
        return t;
    }

    Button button(CharSequence s, boolean primary, View.OnClickListener l) {
        Button b = new Button(c);
        b.setText(s);
        b.setAllCaps(false);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        b.setTextColor(primary ? onAccent : accent);
        b.setBackground(new android.graphics.drawable.RippleDrawable(
                android.content.res.ColorStateList.valueOf(0x302659FF),
                round(primary ? 0xFF295CDD : accentSoft, 17), null));
        b.setStateListAnimator(null);
        b.setPadding(dp(14), dp(10), dp(14), dp(10));
        b.setMinHeight(dp(48));
        b.setOnClickListener(l);
        return b;
    }

    LinearLayout.LayoutParams full(int topDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = dp(topDp);
        return lp;
    }

    LinearLayout.LayoutParams weight(float w, int leftDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, -2, w);
        lp.leftMargin = dp(leftDp);
        return lp;
    }
}
