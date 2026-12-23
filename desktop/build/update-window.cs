// The small window that shows while Windows puts a new version in place. Servus itself is closed at
// that moment, so this is a program of its own. It needs nothing but the .NET Framework that is part
// of Windows 10 and 11, and config.cjs compiles it with the C# 5 compiler that comes with it.
//
// servus-update.exe <process id of the installer> <reopen|close> [seconds, for a picture in tests]
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

[assembly: AssemblyTitle("Servus update")]
[assembly: AssemblyProduct("Servus")]

static class Program
{
    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();

    [STAThread]
    static void Main(string[] values)
    {
        SetProcessDPIAware();
        int installer = 0, seconds = 0;
        if (values.Length > 0) int.TryParse(values[0], out installer);
        if (values.Length > 2) int.TryParse(values[2], out seconds);
        bool reopens = values.Length < 2 || values[1] != "close";
        Application.Run(new UpdateWindow(installer, reopens, seconds));
    }
}

sealed class UpdateWindow : Form
{
    // The same colors as the opening screen of Servus.
    static readonly Color Ground = ColorTranslator.FromHtml("#0a1220");
    static readonly Color Ink = ColorTranslator.FromHtml("#f1f4fa");
    static readonly Color Quiet = ColorTranslator.FromHtml("#9fb0c9");
    static readonly Color Track = ColorTranslator.FromHtml("#17243a");
    static readonly Color Accent = ColorTranslator.FromHtml("#ff9f4d");

    readonly Stopwatch clock = Stopwatch.StartNew();
    readonly DateTime opened = DateTime.Now;
    readonly Timer frames = new Timer { Interval = 16 };
    readonly Timer watch = new Timer { Interval = 300 };
    readonly Image mascot;
    readonly string title, note;
    readonly bool rightToLeft, reopens;
    readonly int installer, seconds;
    readonly float scale;
    DateTime? ended;
    bool leaving;

    public UpdateWindow(int installer, bool reopens, int seconds)
    {
        this.installer = installer;
        this.reopens = reopens;
        this.seconds = seconds;
        string language = Language();
        string[] words = Words(language);
        title = words[1];
        note = reopens ? words[2] : "";
        rightToLeft = language == "ar" || language == "ur";
        mascot = Image.FromStream(Assembly.GetExecutingAssembly().GetManifestResourceStream("mascot"));
        using (Graphics screen = Graphics.FromHwnd(IntPtr.Zero)) scale = screen.DpiX / 96f;

        Text = title;
        using (Bitmap small = new Bitmap(mascot, 64, 64)) Icon = Icon.FromHandle(small.GetHicon());
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Ground;
        ClientSize = new Size(Px(340), Px(324));
        DoubleBuffered = true;
        TopMost = true;
        Opacity = 0;
        using (GraphicsPath edge = Rounded(new RectangleF(0, 0, Width, Height), Px(14))) Region = new Region(edge);

        frames.Tick += delegate { Step(); };
        watch.Tick += delegate { if (Finished()) leaving = true; };
        frames.Start();
        watch.Start();
    }

    int Px(float value) { return (int)Math.Round(value * scale); }

    /// <summary>The language chosen in Servus, or the one of Windows.</summary>
    static string Language()
    {
        try
        {
            string folder = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string saved = File.ReadAllText(Path.Combine(folder, "Servus", "desktop-preferences.json"));
            Match match = Regex.Match(saved, "\"language\"\\s*:\\s*\"([a-z]{2})\"");
            if (match.Success) return match.Groups[1].Value;
        }
        catch (Exception) { }
        return CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
    }

    static string[] Words(string language)
    {
        string[] english = null;
        using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("words"))
        using (StreamReader reader = new StreamReader(stream, Encoding.UTF8))
            for (string line = reader.ReadLine(); line != null; line = reader.ReadLine())
            {
                string[] parts = line.Split('\t');
                if (parts.Length < 3) continue;
                if (parts[0] == language) return parts;
                if (parts[0] == "en") english = parts;
            }
        return english;
    }

    /// <summary>The new Servus shows its own window, or there is nothing left to wait for.</summary>
    bool Finished()
    {
        if (seconds > 0) return clock.Elapsed.TotalSeconds > seconds;
        if (clock.Elapsed.TotalMinutes > 15) return true;
        if (ended == null && !Running(installer)) ended = DateTime.Now;
        if (reopens)
            foreach (Process process in Process.GetProcessesByName("Servus"))
                using (process)
                    try
                    {
                        if (process.StartTime > opened && process.MainWindowHandle != IntPtr.Zero) return true;
                    }
                    catch (Exception) { }
        return ended != null && (DateTime.Now - ended.Value).TotalSeconds > (reopens ? 45 : 0);
    }

    static bool Running(int id)
    {
        try { using (Process process = Process.GetProcessById(id)) return !process.HasExited; }
        catch (Exception) { return false; }
    }

    void Step()
    {
        Opacity = Math.Max(0, Math.Min(1, Opacity + (leaving ? -0.1 : 0.1)));
        if (leaving && Opacity <= 0.01) Close();
        else Invalidate();
    }

    static GraphicsPath Rounded(RectangleF box, float radius)
    {
        GraphicsPath path = new GraphicsPath();
        float size = radius * 2;
        path.AddArc(box.Left, box.Top, size, size, 180, 90);
        path.AddArc(box.Right - size, box.Top, size, size, 270, 90);
        path.AddArc(box.Right - size, box.Bottom - size, size, size, 0, 90);
        path.AddArc(box.Left, box.Bottom - size, size, size, 90, 90);
        path.CloseFigure();
        return path;
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
        double time = clock.Elapsed.TotalSeconds;
        float middle = ClientSize.Width / 2f;

        RectangleF orbit = new RectangleF(middle - Px(82), Px(30), Px(164), Px(164));
        RectangleF disc = RectangleF.Inflate(orbit, -Px(15), -Px(15));
        using (LinearGradientBrush blue = new LinearGradientBrush(
            disc, ColorTranslator.FromHtml("#35578f"), ColorTranslator.FromHtml("#1b2c4a"), 90f))
            g.FillEllipse(blue, disc);

        // The person looks out of the disc and breathes a little.
        float lift = (float)Math.Sin(time * 2.1) * Px(2);
        using (GraphicsPath window = new GraphicsPath())
        {
            window.AddEllipse(disc);
            window.AddRectangle(new RectangleF(disc.Left, 0, disc.Width, disc.Top + disc.Height / 2));
            window.FillMode = FillMode.Winding;
            GraphicsState before = g.Save();
            g.SetClip(window);
            float size = disc.Width * 0.96f;
            g.DrawImage(mascot, middle - size / 2, disc.Bottom - size * 0.95f + lift, size, size);
            g.Restore(before);
        }

        using (Pen track = new Pen(Track, Px(4))) g.DrawEllipse(track, orbit);
        using (Pen arc = new Pen(Accent, Px(4)))
        {
            arc.StartCap = arc.EndCap = LineCap.Round;
            float length = 80 + 45 * (float)Math.Sin(time * 3.2);
            g.DrawArc(arc, orbit, (float)(time * 240 % 360), length);
        }

        using (StringFormat centre = new StringFormat { Alignment = StringAlignment.Center })
        using (Font large = new Font("Segoe UI Semibold", 19 * scale, GraphicsUnit.Pixel))
        using (Font small = new Font("Segoe UI", 14 * scale, GraphicsUnit.Pixel))
        using (SolidBrush ink = new SolidBrush(Ink))
        using (SolidBrush quiet = new SolidBrush(Quiet))
        {
            if (rightToLeft) centre.FormatFlags |= StringFormatFlags.DirectionRightToLeft;
            g.DrawString(title, large, ink, new RectangleF(Px(16), Px(216), ClientSize.Width - Px(32), Px(34)), centre);
            g.DrawString(note, small, quiet, new RectangleF(Px(20), Px(252), ClientSize.Width - Px(40), Px(52)), centre);
        }
    }
}
