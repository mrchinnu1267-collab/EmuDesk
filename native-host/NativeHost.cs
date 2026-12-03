using System;
using System.Runtime.InteropServices;

public static class NativeHost
{
    [DllImport("user32.dll", SetLastError = true)]
    public static extern IntPtr SetParent(IntPtr child, IntPtr newParent);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern IntPtr GetParent(IntPtr handle);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool IsWindow(IntPtr handle);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool ShowWindow(IntPtr handle, int command);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool MoveWindow(
        IntPtr handle,
        int x,
        int y,
        int width,
        int height,
        bool repaint
    );

    [DllImport("user32.dll", SetLastError = true)]
    public static extern IntPtr SetFocus(IntPtr handle);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool SetForegroundWindow(IntPtr handle);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern int GetWindowLong(IntPtr handle, int index);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern int SetWindowLong(
        IntPtr handle,
        int index,
        int value
    );

    public const int GWL_STYLE = -16;
    public const int WS_CHILD = 0x40000000;
    public const int WS_POPUP = unchecked((int)0x80000000);
    public const int WS_CAPTION = 0x00C00000;
    public const int WS_THICKFRAME = 0x00040000;
    public const int SW_SHOW = 5;

    public static bool IsValidWindow(IntPtr handle)
    {
        return handle != IntPtr.Zero && IsWindow(handle);
    }

    public static bool Embed(
        IntPtr child,
        IntPtr parent,
        int width,
        int height
    )
    {
        if (!IsValidWindow(child) || !IsValidWindow(parent))
            return false;

        int style = GetWindowLong(child, GWL_STYLE);

        style &= ~WS_POPUP;
        style &= ~WS_CAPTION;
        style &= ~WS_THICKFRAME;
        style |= WS_CHILD;

        SetWindowLong(child, GWL_STYLE, style);

        SetParent(child, parent);

        MoveWindow(child, 0, 0, width, height, true);
        ShowWindow(child, SW_SHOW);

        return GetParent(child) == parent;
    }

    public static bool Resize(
        IntPtr child,
        int width,
        int height
    )
    {
        if (!IsValidWindow(child))
            return false;

        return MoveWindow(child, 0, 0, width, height, true);
    }
}