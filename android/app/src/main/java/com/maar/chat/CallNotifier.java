package com.maar.chat;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

/** Builds the ringing "incoming call" notification that launches the full-screen call activity. */
public class CallNotifier {
  public static final String CHANNEL = "calls_ring";
  public static final int NOTIF_ID = 4242;
  public static final long TIMEOUT_MS = 45000L;

  public static void ensureChannel(Context c) {
    if (Build.VERSION.SDK_INT < 26) return;
    NotificationManager nm = c.getSystemService(NotificationManager.class);
    Uri ring = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
    AudioAttributes aa = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
    NotificationChannel ch = new NotificationChannel(CHANNEL, "Incoming calls", NotificationManager.IMPORTANCE_HIGH);
    ch.setDescription("Rings when someone calls you on MAAR Chat");
    ch.setSound(ring, aa);
    ch.enableVibration(true);
    ch.setVibrationPattern(new long[] {0, 800, 600, 800, 600, 800});
    ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
    nm.createNotificationChannel(ch);
  }

  @SuppressLint("MissingPermission")
  public static void show(Context c, String name, String conv, boolean video) {
    ensureChannel(c);
    int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    Intent open = new Intent(c, IncomingCallActivity.class)
        .putExtra("name", name).putExtra("conv", conv).putExtra("video", video)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent fullPi = PendingIntent.getActivity(c, 1, open, flags);
    Intent ans = new Intent(c, IncomingCallActivity.class)
        .putExtra("name", name).putExtra("conv", conv).putExtra("video", video).putExtra("auto_answer", true)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent answerPi = PendingIntent.getActivity(c, 2, ans, flags);
    PendingIntent declinePi = PendingIntent.getBroadcast(c, 3, new Intent(c, DeclineReceiver.class), flags);

    Notification n = new NotificationCompat.Builder(c, CHANNEL)
        .setSmallIcon(android.R.drawable.sym_call_incoming)
        .setContentTitle(name)
        .setContentText("Incoming " + (video ? "video" : "audio") + " call")
        .setPriority(NotificationCompat.PRIORITY_MAX)
        .setCategory(NotificationCompat.CATEGORY_CALL)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setOngoing(true).setAutoCancel(false).setTimeoutAfter(TIMEOUT_MS)
        .setFullScreenIntent(fullPi, true).setContentIntent(fullPi)
        .addAction(0, "Decline", declinePi).addAction(0, "Answer", answerPi)
        .build();
    n.flags |= Notification.FLAG_INSISTENT; // keep ringing until answered, declined or timed out
    NotificationManagerCompat.from(c).notify(NOTIF_ID, n);
  }

  public static void cancel(Context c) { NotificationManagerCompat.from(c).cancel(NOTIF_ID); }
}
