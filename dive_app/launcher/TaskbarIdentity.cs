using System;
using System.Diagnostics;
using System.Runtime.InteropServices;

// タスクバーには版別の本体ではなく、常にこのランチャーの起動情報を渡す。
internal static class TaskbarIdentity
{
    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    struct PropertyKey
    {
        public Guid Format;
        public uint Id;
    }

    // x64 の PROPVARIANT。文字列は SetValue の呼び出し中だけ参照される。
    [StructLayout(LayoutKind.Explicit, Size = 24)]
    struct PropVariant
    {
        [FieldOffset(0)] public ushort Type;
        [FieldOffset(8)] public IntPtr Text;
    }

    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore
    {
        void GetCount(out uint count);
        void GetAt(uint index, out PropertyKey key);
        void GetValue(ref PropertyKey key, out PropVariant value);
        void SetValue(ref PropertyKey key, ref PropVariant value);
        void Commit();
    }

    [DllImport("shell32.dll", PreserveSig = false)]
    static extern void SHGetPropertyStoreForWindow(IntPtr hwnd, ref Guid iid, out IPropertyStore store);

    [DllImport("propsys.dll", CharSet = CharSet.Unicode, ExactSpelling = true, PreserveSig = false)]
    static extern void PSGetPropertyKeyFromName(string name, out PropertyKey key);

    static void Set(IPropertyStore store, string name, string text)
    {
        PropertyKey key;
        PSGetPropertyKeyFromName("System.AppUserModel." + name, out key);
        var value = new PropVariant(); // VT_EMPTY でウィンドウ破棄時に解除
        if (text != null)
        {
            value.Type = (ushort)VarEnum.VT_LPWSTR;
            value.Text = Marshal.StringToCoTaskMemUni(text);
        }
        try { store.SetValue(ref key, ref value); }
        finally { Marshal.FreeCoTaskMem(value.Text); }
    }

    internal static void Apply(IntPtr hwnd, string path)
    {
        IPropertyStore store = null;
        try
        {
            Guid iid = typeof(IPropertyStore).GUID;
            SHGetPropertyStoreForWindow(hwnd, ref iid, out store);
            if (path == null) Set(store, "ID", null);
            Set(store, "RelaunchCommand", path == null ? null : "\"" + path + "\"");
            Set(store, "RelaunchDisplayNameResource", path == null ? null : ApplicationName);
            Set(store, "RelaunchIconResource", path == null ? null : path + ",0");
            // ID の登録時点でシェルが再起動情報を読み取る。
            if (path != null) Set(store, "ID", "JinjaDevelopment.DIVE.Desktop");
        }
        catch (ExternalException error) { Debug.WriteLine(error); }
        finally { if (store != null) Marshal.ReleaseComObject(store); }
    }

    const string ApplicationName = "DIVE";
}
