package ru.para.budilnik;

import android.content.*;
import android.provider.AlarmClock;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import static org.junit.Assert.*;
import java.io.File;
import java.time.*;

public class SafeDeviceTest {
    private final Context target = InstrumentationRegistry.getInstrumentation().getTargetContext();
    private final Context isolated = new ContextWrapper(target) {
        @Override public Context getApplicationContext() { return this; }
        @Override public File getFilesDir() { return getDir("testOnly",MODE_PRIVATE); }
        @Override public SharedPreferences getSharedPreferences(String name, int mode) {
            return super.getSharedPreferences("testOnly_" + name, mode);
        }
    };
    private static final String ICS = "BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nDTSTART:20270112T150000\n" +
            "SUMMARY:Тест\nLOCATION:123\nEND:VEVENT\nEND:VCALENDAR";

    @Test public void cacheAndImport() {
        Store st = new Store(isolated);
        assertEquals(1, Schedule.importText(isolated,st,ICS).count);
        long stamp = st.lastUpdate();
        assertNull(Schedule.importText(isolated,st,"<html>"));
        assertNull(Schedule.importText(isolated,st,ICS.substring(0,40)));
        assertNotNull(Schedule.importText(isolated,st,"BEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR"));
        st.setUrl("http://invalid.local");
        assertNull(Schedule.download(isolated,st));
        assertEquals(stamp,st.lastUpdate());
        assertEquals("123",Schedule.loadLocal(isolated).firstByDay.firstEntry().getValue().room);
        assertTrue(Schedule.importText(isolated,st,ICS.replace("SUMMARY:", "STATUS:CANCELLED\nSUMMARY:")).isEmpty());
        assertTrue(Schedule.loadLocal(isolated).isEmpty());
    }

    @Test public void preferences() {
        Store st = new Store(isolated);
        LocalDate d = LocalDate.of(2027,1,12);
        Schedule schedule = Schedule.parse(ICS);
        st.setMorningMin(30); st.setRoadMin(60); st.setShower(false); st.manual("",0,0);
        st.setReminderMin(1240); st.setIntervalMin(7);
        assertEquals(d.atTime(13,30),Plan.automatic(schedule,st,d)[1]);
        st.manual(d.toString(),721,770);
        st.setShower(true);
        Store reopened = new Store(isolated);
        assertEquals(1240,reopened.reminderMin());
        assertEquals(7,reopened.intervalMin());
        assertArrayEquals(new LocalDateTime[]{d.atTime(11,1),d.atTime(11,50)},Plan.draft(schedule,reopened,d));
        assertEquals(d.atTime(12,30),Plan.automatic(schedule,reopened,d)[1]);
        reopened.setShower(false);
        assertArrayEquals(new LocalDateTime[]{d.atTime(12,1),d.atTime(12,50)},Plan.draft(schedule,reopened,d));
    }

    @Test public void clockRequestsWithoutSettingAlarms() {
        assertTrue(Alarms.hasClock(target));
        Intent i = Alarms.setIntent(Alarms.trial(LocalDateTime.of(2026,12,31,23,59)),"Тест");
        assertEquals(AlarmClock.ACTION_SET_ALARM,i.getAction());
        assertTrue(i.getBooleanExtra(AlarmClock.EXTRA_SKIP_UI,false));
        assertEquals(0,i.getIntExtra(AlarmClock.EXTRA_HOUR,-1));
        assertEquals(1,i.getIntExtra(AlarmClock.EXTRA_MINUTES,-1));
        assertNotNull(new Intent(AlarmClock.ACTION_SHOW_ALARMS).resolveActivity(target.getPackageManager()));
    }

    @Test public void duplicateRecord() {
        Store st = new Store(isolated);
        Store.Series s = new Store.Series();
        s.id = "test"; s.dateKey = "2027-01-12";
        s.start = 100000L; s.end = s.start + 1800000L; s.interval = 7; s.exactEnd = true;
        st.putSeries(s);
        assertNotNull(new Store(isolated).overlapping(s.end-1,s.end+1));
        assertNull(st.overlapping(s.end+1,s.end+2));
        assertEquals(6,st.seriesFor(s.dateKey).count());
    }
}