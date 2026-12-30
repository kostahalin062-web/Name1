package com.getcapacitor.myapp;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle state) {
        registerPlugin(ScheduleFiles.class);
        registerPlugin(ScheduleCronet.class);
        super.onCreate(state);
    }
}
