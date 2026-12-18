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
  static volatile IncomingCallActivity current;
  private String conv; private boolean video;
  private final Handler handler = new Handler(Looper.getMainLooper());

  @Override
  protected void onCreate(Bundle b) {
    super.onCreate(b);
    current = this;
    if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
    else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

    Intent in = getIntent();
    String name = in.getStringExtra("name"); conv = in.getStringExtra("conv"); video = in.getBooleanExtra("video", false);

    LinearLayout root = new LinearLayout(this);
    root.setOrientation(LinearLayout.VERTICAL); root.setGravity(Gravity.CENTER);
    GradientDrawable bg = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[] {0xFF3A0F14, 0xFF0B0B0B});
    root.setBackground(bg); root.setPadding(dp(32), dp(32), dp(32), dp(48));
    root.addView(text("MAAR CHAT · " + (video ? "VIDEO CALL" : "AUDIO CALL"), 13, 0xFFAAAAAA, false));

    String initial = (name == null || name.trim().isEmpty()) ? "?" : name.trim().substring(0, 1).toUpperCase();
    TextView avatar = text(initial, 54, Color.WHITE, true);
    GradientDrawable circle = new GradientDrawable(); circle.setShape(GradientDrawable.OVAL); circle.setColor(0xFFD6202F);
    circle.setStroke(dp(6), 0x33FFFFFF); avatar.setBackground(circle);
    LinearLayout.LayoutParams ap = new LinearLayout.LayoutParams(dp(132), dp(132)); ap.topMargin = dp(36); ap.bottomMargin = dp(20);
    root.addView(avatar, ap);

    root.addView(text(name == null ? "Someone" : name, 32, Color.WHITE, true), margin(0, 0));
    root.addView(text("is calling you…", 17, 0xFFCCCCCC, false), margin(dp(6), dp(72)));

    LinearLayout row = new LinearLayout(this); row.setOrientation(LinearLayout.HORIZONTAL); row.setGravity(Gravity.CENTER);
    Button decline = circleBtn("✕", 0xFFD6202F), answer = circleBtn(video ? "▶" : "✆", 0xFF1FBF75);
    row.addView(labeled(decline, "Decline"));
    LinearLayout ans = labeled(answer, "Answer");
    ((LinearLayout.LayoutParams) ans.getLayoutParams()).leftMargin = dp(64);
    row.addView(ans);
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

  /** The caller hung up before we answered. */
  void closeBecauseCancelled() { runOnUiThread(() -> { handler.removeCallbacksAndMessages(null); finish(); }); }

  @Override protected void onDestroy() { if (current == this) current = null; handler.removeCallbacksAndMessages(null); super.onDestroy(); }

  private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
  private TextView text(String s, int sp, int color, boolean bold) {
    TextView t = new TextView(this); t.setText(s); t.setTextSize(sp); t.setTextColor(color); t.setGravity(Gravity.CENTER);
    if (bold) t.setTypeface(Typeface.DEFAULT_BOLD); return t;
  }
  private LinearLayout.LayoutParams margin(int top, int bottom) {
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
    p.topMargin = top; p.bottomMargin = bottom; return p;
  }
  private Button circleBtn(String glyph, int color) {
    Button bt = new Button(this); bt.setText(glyph); bt.setTextColor(Color.WHITE); bt.setTextSize(28); bt.setAllCaps(false);
    GradientDrawable g = new GradientDrawable(); g.setShape(GradientDrawable.OVAL); g.setColor(color); bt.setBackground(g);
    bt.setPadding(0, 0, 0, 0); bt.setMinWidth(0); bt.setMinHeight(0);
    bt.setLayoutParams(new LinearLayout.LayoutParams(dp(76), dp(76))); return bt;
  }
  private LinearLayout labeled(Button b, String label) {
    LinearLayout col = new LinearLayout(this); col.setOrientation(LinearLayout.VERTICAL); col.setGravity(Gravity.CENTER_HORIZONTAL);
    col.addView(b); TextView l = text(label, 14, 0xFFCCCCCC, false);
    LinearLayout.LayoutParams lp = margin(dp(8), 0); col.addView(l, lp);
    col.setLayoutParams(new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));
    return col;
  }
  private Button pill(String s, int color) {
    Button bt = new Button(this); bt.setText(s); bt.setTextColor(Color.WHITE); bt.setTextSize(18); bt.setAllCaps(false);
    GradientDrawable g = new GradientDrawable(); g.setColor(color); g.setCornerRadius(dp(40)); bt.setBackground(g);
    bt.setPadding(dp(32), dp(16), dp(32), dp(16)); bt.setMinWidth(dp(130)); bt.setMinHeight(dp(60)); return bt;
  }
}
