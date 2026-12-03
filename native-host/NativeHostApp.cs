using System;
using System.Runtime.InteropServices;

internal static class NativeHostApp
{
    private const int WS_CHILD = 0x40000000;
    private const int WS_VISIBLE = 0x10000000;
    private const int WS_CLIPSIBLINGS = 0x04000000;
    private const int SS_BLACKRECT = 0x00000004;
    private const uint SWP_SHOWWINDOW = 0x0040;

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT
    {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MSG
    {
        public IntPtr HWnd;
        public uint Message;
        public IntPtr WParam;
        public IntPtr LParam;
        public uint Time;
        public POINT Pt;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode,
        SetLastError = true)]
    private static extern IntPtr CreateWindowEx(
        int exStyle, string className, string windowName,
        int style, int x, int y, int width, int height,
        IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetWindowPos(
        IntPtr hwnd, IntPtr after, int x, int y,
        int width, int height, uint flags);

    [DllImport("user32.dll")]
    private static extern int GetMessage(
        out MSG msg, IntPtr hwnd, uint min, uint max);

    [DllImport("user32.dll")]
    private static extern bool TranslateMessage(ref MSG msg);

    [DllImport("user32.dll")]
    private static extern IntPtr DispatchMessage(ref MSG msg);

    [DllImport("user32.dll")]
    private static extern bool IsWindow(IntPtr hwnd);

    [DllImport("user32.dll")]
    private static extern IntPtr GetModuleHandle(string name);

    [DllImport("user32.dll")]
    private static extern bool DestroyWindow(IntPtr hwnd);

    private static void Main(string[] args)
    {
        IntPtr child = IntPtr.Zero;

        try
        {
            if (args.Length != 5)
                throw new ArgumentException(
                    "Usage: NativeHostApp.exe parentHex x y width height");

            IntPtr parent = new IntPtr(
                Convert.ToInt64(args[0], 16));

            if (!IsWindow(parent))
                throw new InvalidOperationException(
                    "Parent window handle is invalid.");

            int x = int.Parse(args[1]);
            int y = int.Parse(args[2]);
            int width = int.Parse(args[3]);
            int height = int.Parse(args[4]);

            child = CreateWindowEx(
                0,
                "STATIC",
                "",
                WS_CHILD | WS_VISIBLE |
                WS_CLIPSIBLINGS | SS_BLACKRECT,
                x, y, width, height,
                parent,
                IntPtr.Zero,
                GetModuleHandle(null),
                IntPtr.Zero);

            if (child == IntPtr.Zero)
                throw new System.ComponentModel.Win32Exception(
                    Marshal.GetLastWin32Error());

            Console.WriteLine(
                "Native child window created: 0x" +
                child.ToInt64().ToString("X"));

            Console.WriteLine("Close this helper with Ctrl+C.");

            MSG msg;
            while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0)
            {
                TranslateMessage(ref msg);
                DispatchMessage(ref msg);
            }
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine(ex.Message);
            Environment.ExitCode = 1;
        }
        finally
        {
            if (child != IntPtr.Zero && IsWindow(child))
                DestroyWindow(child);
        }
    }
}