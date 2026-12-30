package ru.para.budilnik;

import org.junit.Test;
import static org.junit.Assert.*;
import java.time.*;
import java.io.*;
import java.util.*;

public class UpdateTest {
    private static final LocalDate D = LocalDate.of(2026,12,31);
    private static final String BEGIN = "BEGIN:VCALENDAR\nVERSION:2.0\n";
    private static final String END = "END:VCALENDAR";
    private static String event(String date) {
        return "BEGIN:VEVENT\nDTSTART:" + date + "T080000\nSUMMARY:Лекция\nEND:VEVENT\n";
    }

    @Test public void onlyTomorrowEvenIfNextWeekHasLessons() {
        Schedule s = Schedule.parse(BEGIN+event("20270112")+END);
        assertEquals(LocalDate.of(2027,1,1),Plan.tomorrow(D));
        assertNull(s.firstByDay.get(Plan.tomorrow(D)));
        assertNotNull(s.firstByDay.get(Plan.tomorrow(LocalDate.of(2027,1,11))));
    }

    @Test public void earlierNapDoesNotMoveToNextDay() {
        LocalDateTime now = D.atTime(14,0);
        LocalDateTime[] early = Alarms.manualWindow(D.plusDays(1),870,875,true,now);
        assertEquals(D.atTime(13,30),early[0]);
        assertFalse(Alarms.settable(early[1],now));
        assertEquals(D.atTime(14,30),Alarms.manualWindow(D.plusDays(1),870,875,false,now)[0]);
    }

    @Test public void links() {
        String expected = "https://www.asu.ru/timetable/students/15/98765/?date=20261228-20270117&file=98765.ics";
        for (String suffix : new String[]{"", "/", "/?date=20260101", "/?file=98765.ics"})
            assertEquals(expected, new Timetable("asu.ru/timetable/students/15/98765"+suffix,D).url);
        assertEquals(Store.ASU_URL, Timetable.normalize(Store.DEFAULT_URL));
        assertEquals("https://example.org/a.ics", new Timetable("https://example.org/a.ics",D).url);
    }

    @Test public void monday() {
        Timetable thisWeek = new Timetable(Store.ASU_URL,D.plusDays(3));
        Timetable next = new Timetable(Store.ASU_URL,D.plusDays(4));
        assertEquals(thisWeek.monday.plusWeeks(1),next.monday);
        assertEquals(next.monday.plusDays(20), next.sunday);
    }

    @Test public void exactThreeWeeks() {
        Schedule s = Schedule.parse(BEGIN+event("20261227")+event("20261228")+event("20261228")+
                event("20270117")+event("20270118")+END);
        Timetable t = new Timetable(Store.ASU_URL,D);
        s.limit(t.monday,t.sunday);
        assertEquals(2,s.count);
        assertEquals(t.monday,s.firstByDay.firstKey());
        assertEquals(t.sunday,s.firstByDay.lastKey());
    }

    @Test public void badIcs() {
        for (String input : new String[]{"","<html>", BEGIN, BEGIN+event("20270230")+END,
                BEGIN+"BEGIN:VEVENT\nEND:VEVENT\n"+END, BEGIN+event("20261231")+"BEGIN:VEVENT\n"+END}) {
            try { Schedule.parse(input); fail(); } catch (IllegalArgumentException expected) { }
        }
        assertTrue(Schedule.parse(BEGIN + END).isEmpty());
    }

    @Test public void fallback() {
        List<Boolean> calls = new ArrayList<>();
        String data = new Timetable(Store.ASU_URL,D).retrieve((nativeNet,log) -> {
            calls.add(nativeNet);
            if (nativeNet) throw new java.net.SocketTimeoutException();
            return BEGIN + END;
        },new StringBuilder());
        assertEquals(Arrays.asList(true,false),calls);
        assertEquals(BEGIN+END,data);
    }

    @Test public void offline() {
        StringBuilder report = new StringBuilder();
        assertNull(new Timetable(Store.ASU_URL,D).retrieve((nativeNet,log) -> {
            throw new java.net.UnknownHostException();
        },report));
        assertTrue(report.toString().contains("DNS"));
    }

    @Test public void serverDenialStopsRetries() {
        StringBuilder report = new StringBuilder();
        assertNull(new Timetable(Store.ASU_URL,D).retrieve((nativeNet,log) -> {
            assertTrue(nativeNet); log.append("HTTP 403"); return null;
        },report));
        assertTrue(report.toString().contains("403"));
    }

    @Test public void midnightAndShift() {
        LocalDateTime[] base = Alarms.range(D,1430,20,false);
        assertEquals(D.minusDays(1).atTime(23,50),base[0]);
        assertEquals(D.atTime(0,20),base[1]);
        for (int step=1;step<=10;step++) {
            List<LocalDateTime> before = Alarms.series(base,step);
            List<LocalDateTime> shifted = Alarms.series(Alarms.range(D,1430,20,true),step);
            for (int i=0;i<before.size();i++) assertEquals(before.get(i).minusHours(1),shifted.get(i));
            assertEquals(base[1],before.get(before.size()-1));
            assertEquals(before,Alarms.series(Alarms.range(D,1430,20,false),step));
        }
    }

    @Test public void trialAcrossMidnight() {
        assertEquals(D.plusDays(1).atTime(0,1),Alarms.trial(D.atTime(23,59)));
    }

    @Test public void shortFinalGap() {
        Store.Series s = new Store.Series();
        s.exactEnd = true; s.interval = 7; s.start = 0; s.end = 30*60000L;
        assertEquals(6,s.count());
        assertEquals(s.end,s.nextAfter(28*60000L));
        assertEquals(s.end,s.lastTime());
        assertEquals(-1,s.nextAfter(s.end));
    }
}