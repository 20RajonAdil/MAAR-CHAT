package com.maar.chat;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class DeclineReceiver extends BroadcastReceiver {
  @Override public void onReceive(Context context, Intent intent) { CallNotifier.cancel(context); }
}
