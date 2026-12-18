package com.maar.chat;

import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/** Handles call pushes natively (works when the app is closed); everything else goes to the Capacitor plugin. */
public class CallMessagingService extends MessagingService {
  @Override
  public void onMessageReceived(@NonNull RemoteMessage message) {
    Map<String, String> d = message.getData();
    if ("call_cancel".equals(d.get("type"))) { // the caller hung up: stop ringing
      CallNotifier.cancel(this);
      IncomingCallActivity a = IncomingCallActivity.current;
      if (a != null) a.closeBecauseCancelled();
      return;
    }
    if ("call".equals(d.get("type")) && d.get("caller_name") != null) {
      // In the foreground the web app shows its own incoming-call screen.
      if (!MainActivity.foreground) {
        CallNotifier.show(this, d.get("caller_name"), d.get("conversation_id"), "true".equals(d.get("video")));
      }
      return;
    }
    super.onMessageReceived(message);
  }
}
