// Windows .NET Framework / Windows PowerShell 5.1. Read-only target observation.
using System;
using System.IO;
using System.Diagnostics;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

public static class R5Observer {
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int x,y; }
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int l,t,r,b; }
    [StructLayout(LayoutKind.Sequential)] public struct PLACEMENT { public int length, flags, showCmd; public POINT min,max; public RECT normal; }
    [StructLayout(LayoutKind.Sequential)] public struct WINDOWPOS { public IntPtr hwnd,after; public int x,y,cx,cy; public uint flags; }
    public delegate void EventProc(IntPtr hook,uint ev,IntPtr h,int obj,int child,uint thread,uint time);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr h,ref PLACEMENT p);
    [DllImport("user32.dll")] static extern IntPtr GetTopWindow(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,uint kind);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder s,int n);
    [DllImport("user32.dll",EntryPoint="GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtr(IntPtr h,int i);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint start,uint end,IntPtr module,EventProc callback,uint pid,uint thread,uint flags);
    [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr h);
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
    static StreamWriter output;
    static Stopwatch clock=new Stopwatch();
    static Helper a,b;
    static IntPtr target;
    static uint targetPid;
    static bool armed, finished, pendingDown;
    static int phase;
    static int dCount;
    static string hostLog;
    static int hostLines, targetLines;
    static object lastHost;
    static string lastHostUtc;
    public static int DurationSeconds=180;
    public sealed class ComboEdges {
        string current;
        public string Released,Pressed;
        public void Feed(string next) {Released=null;Pressed=null;if(next==current)return;Released=current;Pressed=next;current=next;}
    }
    static ComboEdges edges=new ComboEdges();
    public static string EdgeSelfTest() {
        var e=new ComboEdges();int presses=0,releases=0;
        foreach(var key in new string[]{"Win+D",null,"Win+D",null}) {e.Feed(key);if(e.Pressed!=null)presses++;if(e.Released!=null)releases++;}
        if(presses!=2||releases!=2)throw new Exception("D release while Win remains held must preserve both edges");
        e.Feed("Win+D");e.Feed("Win+Shift+M");if(e.Released!="Win+D"||e.Pressed!="Win+Shift+M")throw new Exception("switch must finalize previous combination");
        return "Pure edge fixtures passed; no keys were sent.";
    }
    static bool mousePrevious;
    static long previousPoll=-1;
    class PendingSample { public long Due;public int Sequence;public bool Contaminated; }
    static List<PendingSample> pendingSamples=new List<PendingSample>();
    static void ReleaseCombo() {
        phase++;if(pendingCombo=="Win+D")dCount++;else dCount=0;
        Log(new {stage="manual-key-release",combo=pendingCombo,sequence=phase,dOrdinal=dCount,captureVersion=2,winStillHeld=Down(0x5B)||Down(0x5C)});
        pendingSamples.Add(new PendingSample {Due=clock.ElapsedMilliseconds+300,Sequence=phase});
        pendingDown=false;
    }
    public static void Configure(string path,int duration) { hostLog=path;DurationSeconds=duration; }
    static void TailFile(string path,ref int cursor,bool host) {
        if(String.IsNullOrEmpty(path)||!File.Exists(path))return;
        try {
            string text;using(var stream=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite))using(var reader=new StreamReader(stream))text=reader.ReadToEnd();
            var lines=text.Split(new[]{'\n'},StringSplitOptions.RemoveEmptyEntries);
            if(lines.Length<cursor){cursor=0;Log(new{stage="source-log-truncated"});}
            while(cursor<lines.Length){
                try {var value=Json.DeserializeObject(lines[cursor]);if(host){lastHost=value;lastHostUtc=DateTime.UtcNow.ToString("o");}Log(new{stage=host?"host-source":"target-source",source=value,receivedUtc=DateTime.UtcNow.ToString("o")});cursor++;}
                catch(ArgumentException){break;}
            }
        } catch(IOException){Log(new{stage="source-log-read-retry"});}
    }
    static void TailHost() {
        TailFile(hostLog,ref hostLines,true);
        if(!String.IsNullOrEmpty(hostLog))TailFile(Path.Combine(Path.GetDirectoryName(hostLog),"r5-target.jsonl"),ref targetLines,false);
    }
    static long sampleAt, armedAt;
    static string pendingCombo;
    static Label status;
    static EventProc callback;
    static IntPtr hook;
    static bool smoke;
    public static void Smoke(int processId,long window,string directory) { smoke=true;Run(processId,window,directory); }
    static string Class(IntPtr h) { var s=new StringBuilder(256);GetClassName(h,s,256);return s.ToString(); }
    static string Hex(IntPtr h) { return "0x"+h.ToInt64().ToString("X"); }
    static void Log(object value) {
        if(output==null)return;
        output.WriteLine(Json.Serialize(new {elapsedMs=clock.ElapsedMilliseconds,armedElapsedMs=armed?(long?)(clock.ElapsedMilliseconds-armedAt):null,utc=DateTime.UtcNow.ToString("o"),phase=phase,data=value}));
        output.Flush();
    }
    static object Row(string label,IntPtr h) {
        var p=new PLACEMENT();p.length=Marshal.SizeOf(typeof(PLACEMENT));
        bool valid=IsWindow(h), ok=valid&&GetWindowPlacement(h,ref p);
        long style=valid?GetWindowLongPtr(h,-16).ToInt64():0, ex=valid?GetWindowLongPtr(h,-20).ToInt64():0;
        IntPtr owner=valid?GetWindow(h,4):IntPtr.Zero;
        uint windowPid;GetWindowThreadProcessId(h,out windowPid);
        return new {label=label,pid=windowPid,hwnd=Hex(h),valid=valid,iconic=valid&&IsIconic(h),visible=valid&&IsWindowVisible(h),placementOK=ok,showCmd=p.showCmd,placementFlags=p.flags,rect=p.normal,owner=Hex(owner),ownerClass=Class(owner),style=style,exstyle=ex,minimizeBox=(style&0x20000)!=0,toolWindow=(ex&0x80)!=0,appWindow=(ex&0x40000)!=0,topmost=(ex&8)!=0};
    }
    static void Sample(string stage) {
        uint pid;GetWindowThreadProcessId(target,out pid);
        if(pid!=targetPid || !IsWindow(target)) { Log(new {stage="target-lost-or-reused",expectedPid=targetPid});finished=true;return; }
        var order=new List<object>();IntPtr h=GetTopWindow(IntPtr.Zero);
        for(int rank=0;rank<10000&&h!=IntPtr.Zero;rank++,h=GetWindow(h,2)) {
            string label=h==target?"target":h==a.Handle?"helper-a":h==b.Handle?"helper-b":null;
            if(label!=null)order.Add(new {label=label,rank=rank});
        }
        IntPtr fg=GetForegroundWindow();
        TailHost();
        Log(new {stage=stage,pid=targetPid,lastHost=lastHost,lastHostReceivedUtc=lastHostUtc,foregroundClass=Class(fg),foregroundRole=fg==target?"target":fg==a.Handle?"helper-a":fg==b.Handle?"helper-b":"other",order=order,windows=new object[]{Row("target",target),Row("helper-a",a.Handle),Row("helper-b",b.Handle)}});
    }
    static bool Down(int key) {return (GetAsyncKeyState(key)&0x8000)!=0;}
    static void Tick(object sender,EventArgs args) {
        if(!armed||finished)return;
        if(previousPoll>=0&&clock.ElapsedMilliseconds-previousPoll>100)Log(new {stage="poll-gap",gapMs=clock.ElapsedMilliseconds-previousPoll});
        previousPoll=clock.ElapsedMilliseconds;
        bool win=Down(0x5B)||Down(0x5C), d=win&&Down(0x44), m=win&&Down(0x10)&&Down(0x4D);
        string combo=d?"Win+D":m?"Win+Shift+M":null;
        // Finalize the old key at combination release, even if Win remains held.
        edges.Feed(combo);
        if(edges.Released!=null&&pendingDown)ReleaseCombo();
        if(edges.Pressed!=null) {
            foreach(var item in pendingSamples)item.Contaminated=true;
            pendingDown=true;pendingCombo=combo;
            Log(new {stage="key-down-identity",sequence=phase+1,combo=combo,captureVersion=2});
            Sample("manual-key-down-"+combo);
        }
        for(int i=0;i<pendingSamples.Count;) {
            var item=pendingSamples[i];
            if(clock.ElapsedMilliseconds<item.Due){i++;continue;}
            Log(new {stage="key-sample-link",sequence=item.Sequence,contaminated=item.Contaminated,captureVersion=2});
            Sample("after-manual-key");pendingSamples.RemoveAt(i);
        }
        bool mouse=Down(1)||Down(2)||Down(4);
        if(mouse&&!mousePrevious)Log(new{stage="mouse-button-intervention",caution="waiting-alone cannot be inferred across this event"});
        mousePrevious=mouse;
        if(clock.ElapsedMilliseconds>=sampleAt) {sampleAt=clock.ElapsedMilliseconds+200;Sample("passive");}
        if(clock.ElapsedMilliseconds-armedAt>DurationSeconds*1000L) {
            Sample("observation-ended-no-window-restore");finished=true;
            status.Text="Sampling ended. Close helpers. No target or other app was restored.";
        }
    }
    class Helper:Form {
        readonly string label;
        public Helper(string value,int x) {label=value;Text="SL006 R5 own normal "+value;Left=x;Top=160;Width=480;Height=280;StartPosition=FormStartPosition.Manual;MinimizeBox=true;MaximizeBox=true;ShowInTaskbar=true;}
        protected override void WndProc(ref Message msg) {
            int id=msg.Msg;
            if(id==6||id==0x18||id==0x46||id==0x47) {
                object position=null;
                if((id==0x46||id==0x47)&&msg.LParam!=IntPtr.Zero) {
                    var p=(WINDOWPOS)Marshal.PtrToStructure(msg.LParam,typeof(WINDOWPOS));
                    // Do not retain hwndInsertAfter of an unrelated user application.
                    position=new {flags=p.flags,x=p.x,y=p.y,width=p.cx,height=p.cy};
                }
                Log(new {stage="own-native-message",label=label,message=id,wParam=msg.WParam.ToInt64(),position=position});
            }
            base.WndProc(ref msg);
        }
    }
    public static void Run(int processId,long window,string directory) {
        targetPid=(uint)processId;target=new IntPtr(window);
        if(target==IntPtr.Zero)throw new Exception("An exact target HWND is required. Read it from the target's own diagnostic log; do not guess a window.");
        uint actual;GetWindowThreadProcessId(target,out actual);
        if(actual!=targetPid||!IsWindow(target))throw new Exception("Target HWND/PID mismatch.");
        Directory.CreateDirectory(directory);
        using(output=new StreamWriter(Path.Combine(directory,"passive.jsonl"),false,new UTF8Encoding(false))) {
            clock.Start();TailHost();
            a=new Helper("helper-a",180);b=new Helper("helper-b",430);
            status=new Label {Left=12,Top=12,Width=440,Height=95,Text="ARM once before mode changes. Passive observation lasts "+DurationSeconds+"s. Physical Win+D pairs: release keys and wait >=3s between presses. Mode changes are manual; mouse/foreground interventions are logged. No automatic window restore."};
            var arm=new Button {Left=12,Top=115,Width=220,Text="ARM passive observation"};
            arm.Click+=(s,e)=>{if(armed)return;phase=0;dCount=0;armedAt=clock.ElapsedMilliseconds;armed=true;arm.Enabled=false;status.Text="ARMED capture v2. Mode/key timing is being recorded. Release D between presses (Win may stay held); wait >=3s between combinations. Do not close until sampling ends.";Sample("before-first-win-d");Log(new{stage="armed",policy="no show/hide/focus/restore calls after arming"});};
            a.Controls.Add(status);a.Controls.Add(arm);
            callback=(h,ev,w,obj,child,thread,time)=>{if(w==target&&(obj==0||obj==-4))Log(new {stage="target-out-of-context-WinEvent",eventId=ev,eventTime=time,objectId=obj,childId=child});};
            // Out-of-context PID-filtered event subscription; no target WndProc injection.
            hook=SetWinEventHook(0x0003,0x800B,IntPtr.Zero,callback,targetPid,0,0);
            Log(new {stage="observer-start",captureVersion=2,targetPid=targetPid,hwnd=Hex(target),winEventHookAvailable=hook!=IntPtr.Zero,targetNativeMessages="not available externally; use target's own trace",privacy="no GetWindowText calls"});
            var timer=new System.Windows.Forms.Timer {Interval=25};timer.Tick+=Tick;
            var smokeTimer=new System.Windows.Forms.Timer {Interval=1500};
            if(smoke) { smokeTimer.Tick+=(s,e)=>{if(!armed){arm.PerformClick();return;}Sample("observer-smoke-no-keys");smokeTimer.Stop();a.Close();}; }
            try {a.Show();b.Show();Sample("helpers-created");timer.Start();if(smoke){smokeTimer.Start();}Application.Run(a);}
            finally {smokeTimer.Stop();smokeTimer.Dispose();timer.Stop();timer.Dispose();if(hook!=IntPtr.Zero)UnhookWinEvent(hook);if(!b.IsDisposed)b.Close();Log(new {stage="observer-exit",completedStages=phase});}
        }
        output=null;
    }
}
