package com.maar.chat;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Native full-screen call screen. Shows over the lock screen without exposing any chat content. */
public class IncomingCallActivity extends Activity {
  private String conv; private boolean video;
  private final Handler handler = new Handler(Looper.getMainLooper());

  @Override
  protected void onCreate(Bundle b) {
    super.onCreate(b);
    if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
    else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

    Intent in = getIntent();
    String name = in.getStringExtra("name"); conv = in.getStringExtra("conv"); video = in.getBooleanExtra("video", false);

    LinearLayout root = new LinearLayout(this);
    root.setOrientation(LinearLayout.VERTICAL); root.setGravity(Gravity.CENTER);
    root.setBackgroundColor(0xFF0B0B0B); root.setPadding(dp(32), dp(32), dp(32), dp(32));
    root.addView(text("MAAR Chat", 16, 0xFFAAAAAA, false));
    root.addView(text(name == null ? "Someone" : name, 34, Color.WHITE, true), margin(dp(24), 0));
    root.addView(text("Incoming " + (video ? "video" : "audio") + " call…", 18, 0xFFCCCCCC, false), margin(dp(8), dp(64)));
    LinearLayout row = new LinearLayout(this); row.setOrientation(LinearLayout.HORIZONTAL); row.setGravity(Gravity.CENTER);
    Button decline = pill("Decline", 0xFF7A1520), answer = pill("Answer", 0xFF1F9D57);
    row.addView(decline, margin(0, 0)); row.addView(answer, margin(0, 0));
    ((LinearLayout.LayoutParams) answer.getLayoutParams()).leftMargin = dp(24);
    root.addView(row);
    setContentView(root);

    decline.setOnClickListener(v -> { CallNotifier.cancel(this); finish(); });
    answer.setOnClickListener(v -> answer());
    handler.postDelayed(() -> { CallNotifier.cancel(this); finish(); }, CallNotifier.TIMEOUT_MS);
    if (in.getBooleanExtra("auto_answer", false)) answer();
  }

  private void answer() {
    handler.removeCallbacksAndMessages(null);
    CallNotifier.cancel(this);
    CallBridgePlugin.store(this, conv, video);
    KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
    if (Build.VERSION.SDK_INT >= 26 && km.isKeyguardLocked()) {
      // The phone must be unlocked before the app (and the user's chats) can open.
      km.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
        @Override public void onDismissSucceeded() { openApp(); }
        @Override public void onDismissCancelled() { finish(); }
        @Override public void onDismissError() { finish(); }
      });
    } else openApp();
  }

  private void openApp() {
    startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP));
    finish();
  }

  @Override protected void onDestroy() { handler.removeCallbacksAndMessages(null); super.onDestroy(); }

  private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
  private TextView text(String s, int sp, int color, boolean bold) {
    TextView t = new TextView(this); t.setText(s); t.setTextSize(sp); t.setTextColor(color); t.setGravity(Gravity.CENTER);
    if (bold) t.setTypeface(Typeface.DEFAULT_BOLD); return t;
  }
  private LinearLayout.LayoutParams margin(int top, int bottom) {
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
    p.topMargin = top; p.bottomMargin = bottom; return p;
  }
  private Button pill(String s, int color) {
    Button bt = new Button(this); bt.setText(s); bt.setTextColor(Color.WHITE); bt.setTextSize(18); bt.setAllCaps(false);
    GradientDrawable g = new GradientDrawable(); g.setColor(color); g.setCornerRadius(dp(40)); bt.setBackground(g);
    bt.setPadding(dp(32), dp(16), dp(32), dp(16)); bt.setMinWidth(dp(130)); bt.setMinHeight(dp(60)); return bt;
  }
}
