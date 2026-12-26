package in.dharti.app;

import android.Manifest;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.provider.CallLog;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Sends missed calls to the office. With no signal Android keeps the job and tries again later. */
public class SendCalls extends JobService {

    private static final int JOB = 5544, MOST = 100;
    private Thread work;

    static void soon(Context context, long wait) {
        JobInfo job = new JobInfo.Builder(JOB, new ComponentName(context, SendCalls.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setMinimumLatency(wait).setOverrideDeadline(wait + 15000)
            .setBackoffCriteria(30000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).build();
        context.getSystemService(JobScheduler.class).schedule(job);
    }

    static void cancel(Context context) {
        context.getSystemService(JobScheduler.class).cancel(JOB);
    }

    /** Calls nobody picked up since the switch was turned on, oldest first, that the office does not have yet. */
    static JSONArray missed(Context context) {
        JSONArray calls = new JSONArray();
        if (context.checkSelfPermission(Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) return calls;
        SharedPreferences m = MissedCalls.memory(context);
        String[] columns = { CallLog.Calls._ID, CallLog.Calls.NUMBER, CallLog.Calls.DATE };
        String where = CallLog.Calls.DATE + " > ? AND " + CallLog.Calls.TYPE + " IN (" + CallLog.Calls.MISSED_TYPE + "," + CallLog.Calls.REJECTED_TYPE + ")";
        long after = Math.max(m.getLong("since", Long.MAX_VALUE), m.getLong("sent", 0));
        try (Cursor c = context.getContentResolver().query(CallLog.Calls.CONTENT_URI, columns, where, new String[] { String.valueOf(after) }, CallLog.Calls.DATE + " ASC")) {
            while (c != null && calls.length() < MOST && c.moveToNext()) {
                String number = c.getString(1);
                calls.put(new JSONObject().put("id", c.getLong(2) + "-" + c.getLong(0)).put("number", number == null ? "" : number.substring(0, Math.min(24, number.length()))).put("at", Instant.ofEpochMilli(c.getLong(2)).toString()).put("ms", c.getLong(2)));
            }
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        return calls;
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        work = new Thread(() -> {
            boolean again;
            try {
                again = !send();
            } catch (Exception e) {
                again = true;
            }
            jobFinished(params, again);
        });
        work.start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        if (work != null) work.interrupt();
        return true;
    }

    /** True when there is nothing left to do. */
    private boolean send() throws Exception {
        SharedPreferences m = MissedCalls.memory(this);
        JSONArray calls = missed(this);
        if (!m.getBoolean("on", false) || calls.length() == 0) return true;
        HttpURLConnection http = (HttpURLConnection) new URL(m.getString("server", "") + "/api/requests/calls").openConnection();
        try {
            http.setRequestMethod("POST");
            http.setConnectTimeout(8000);
            http.setReadTimeout(20000);
            http.setInstanceFollowRedirects(false);
            http.setDoOutput(true);
            http.setRequestProperty("Content-Type", "application/json");
            http.setRequestProperty("X-Dharti-App", "1");
            http.setRequestProperty("Authorization", "Bearer " + m.getString("token", ""));
            try (OutputStream out = http.getOutputStream()) {
                out.write(new JSONObject().put("calls", calls).toString().getBytes(StandardCharsets.UTF_8));
            }
            int code = http.getResponseCode();
            if (code == 201) {
                m.edit().putLong("sent", calls.getJSONObject(calls.length() - 1).getLong("ms")).putLong("sentAt", System.currentTimeMillis()).remove("problem").apply();
                return calls.length() < MOST;
            }
            if (code == 401 || code == 403) {
                m.edit().putString("problem", "signin").apply();
                return true;
            }
            return false;
        } finally {
            http.disconnect();
        }
    }
}
