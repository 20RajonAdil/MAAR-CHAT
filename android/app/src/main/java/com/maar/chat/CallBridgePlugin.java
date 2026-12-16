package com.maar.chat;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Lets the web app find out that the user just answered a call from the native call screen. */
@CapacitorPlugin(name = "CallBridge")
public class CallBridgePlugin extends Plugin {
  private static final String PREFS = "call_bridge";

  public static void store(Context c, String conv, boolean video) {
    c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
        .putString("conv", conv).putBoolean("video", video).putLong("ts", System.currentTimeMillis()).apply();
  }

  @PluginMethod
  public void getPending(PluginCall call) {
    SharedPreferences p = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    JSObject out = new JSObject();
    String conv = p.getString("conv", null);
    if (conv != null && System.currentTimeMillis() - p.getLong("ts", 0) < 60000) {
      out.put("conversation_id", conv); out.put("video", p.getBoolean("video", false));
    }
    p.edit().clear().apply();
    call.resolve(out);
  }
}
