package in.dharti.app;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** The switch on the Requests screen. When it is on, calls nobody picks up on this phone become requests in the office. */
@CapacitorPlugin(name = "MissedCalls", permissions = { @Permission(alias = "calls", strings = { Manifest.permission.READ_PHONE_STATE, Manifest.permission.READ_CALL_LOG }) })
public class MissedCalls extends Plugin {

    static SharedPreferences memory(Context context) {
        return context.getSharedPreferences("missed_calls", Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void state(PluginCall call) {
        if (memory(getContext()).getBoolean("on", false)) SendCalls.soon(getContext(), 0);
        answer(call);
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("calls") == PermissionState.GRANTED) turnOn(call);
        else requestPermissionForAlias("calls", call, "allowed");
    }

    @PermissionCallback
    private void allowed(PluginCall call) {
        if (getPermissionState("calls") == PermissionState.GRANTED) turnOn(call);
        else answer(call);
    }

    private void turnOn(PluginCall call) {
        String server = call.getString("server", ""), token = call.getString("token", "");
        if (server.isEmpty() || token.isEmpty()) {
            call.reject("Sign in first.");
            return;
        }
        // Calls from before this moment are never sent
        memory(getContext()).edit().clear().putBoolean("on", true).putString("server", server).putString("token", token).putLong("since", System.currentTimeMillis()).apply();
        answer(call);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        memory(getContext()).edit().clear().apply();
        SendCalls.cancel(getContext());
        answer(call);
    }

    private void answer(PluginCall call) {
        SharedPreferences m = memory(getContext());
        boolean on = m.getBoolean("on", false) && getPermissionState("calls") == PermissionState.GRANTED;
        JSObject o = new JSObject();
        o.put("on", on);
        o.put("waiting", on ? SendCalls.missed(getContext()).length() : 0);
        o.put("sentAt", m.getLong("sentAt", 0));
        o.put("problem", m.getString("problem", ""));
        call.resolve(o);
    }
}
