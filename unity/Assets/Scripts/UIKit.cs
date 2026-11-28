using System;
using UnityEngine;
using UnityEngine.UI;

namespace Hyd3D
{
    // Small helpers to build uGUI in code (no prefabs, so the project stays text-only).
    public static class UIKit
    {
        public static Font font;
        public static Sprite round, circle, arrow;
        public static readonly Color Ink = new Color32(246, 239, 226, 255);
        public static readonly Color Glass = new Color32(24, 21, 18, 200);
        public static readonly Color GlassLight = new Color32(255, 255, 255, 28);
        public static readonly Color Sand = new Color32(220, 203, 170, 255);
        public static readonly Color Yellow = new Color32(242, 196, 12, 255);
        public static readonly Color Red = new Color32(196, 34, 46, 230);
        public static readonly Color Green = new Color32(47, 125, 50, 230);
        public static readonly Color Dark = new Color32(26, 23, 20, 255);
        public static readonly Color Dim = new Color(0f, 0f, 0f, 0.55f);

        public static void Init()
        {
            font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            round = RoundSprite(96, 32);
            circle = RoundSprite(128, 64);
            arrow = ArrowSprite(64);
        }

        static Sprite RoundSprite(int size, int r)
        {
            var t = new Texture2D(size, size, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear };
            var px = new Color32[size * size];
            for (int y = 0; y < size; y++)
                for (int x = 0; x < size; x++)
                {
                    float cx = Mathf.Clamp(x + 0.5f, r, size - r), cy = Mathf.Clamp(y + 0.5f, r, size - r);
                    float d = Mathf.Sqrt((x + 0.5f - cx) * (x + 0.5f - cx) + (y + 0.5f - cy) * (y + 0.5f - cy));
                    byte a = (byte)(Mathf.Clamp01(r - d + 0.5f) * 255);
                    px[y * size + x] = new Color32(255, 255, 255, a);
                }
            t.SetPixels32(px); t.Apply();
            return Sprite.Create(t, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), 100f, 0, SpriteMeshType.FullRect, new Vector4(r, r, r, r));
        }
        static Sprite ArrowSprite(int s)
        {
            var t = new Texture2D(s, s, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            var px = new Color32[s * s];
            for (int y = 0; y < s; y++)
                for (int x = 0; x < s; x++)
                {
                    // upward-pointing chevron arrow
                    float u = (x + 0.5f) / s - 0.5f, v = (y + 0.5f) / s;
                    float halfW = (1f - v) * 0.48f;
                    bool head = v > 0.08f && v < 0.95f && Mathf.Abs(u) < halfW;
                    bool notch = v < 0.42f && Mathf.Abs(u) < (0.42f - v) * 0.9f;
                    px[y * s + x] = new Color32(255, 255, 255, (byte)(head && !notch ? 255 : 0));
                }
            t.SetPixels32(px); t.Apply();
            return Sprite.Create(t, new Rect(0, 0, s, s), new Vector2(0.5f, 0.5f), 100f);
        }

        public static RectTransform RT(string name, Transform parent)
        {
            var go = new GameObject(name, typeof(RectTransform));
            go.transform.SetParent(parent, false);
            return (RectTransform)go.transform;
        }
        // anchor: (0,0) bottom-left .. (1,1) top-right; pos is relative to that anchor
        public static RectTransform At(RectTransform r, Vector2 anchor, Vector2 pivot, Vector2 pos, Vector2 size)
        {
            r.anchorMin = r.anchorMax = anchor; r.pivot = pivot; r.anchoredPosition = pos; r.sizeDelta = size;
            return r;
        }
        public static RectTransform Fill(RectTransform r, float inset = 0f)
        {
            r.anchorMin = Vector2.zero; r.anchorMax = Vector2.one; r.offsetMin = new Vector2(inset, inset); r.offsetMax = new Vector2(-inset, -inset);
            return r;
        }
        public static Image Img(Transform parent, string name, Sprite sprite, Color c)
        {
            var r = RT(name, parent);
            var i = r.gameObject.AddComponent<Image>();
            i.sprite = sprite; i.color = c;
            if (sprite == round) i.type = Image.Type.Sliced;
            return i;
        }
        public static Text Txt(Transform parent, string s, int size, Color c, TextAnchor a, bool bold = false)
        {
            var r = RT("text", parent);
            var t = r.gameObject.AddComponent<Text>();
            t.font = font; t.text = s; t.fontSize = size; t.color = c; t.alignment = a;
            t.fontStyle = bold ? FontStyle.Bold : FontStyle.Normal;
            t.horizontalOverflow = HorizontalWrapMode.Wrap; t.verticalOverflow = VerticalWrapMode.Overflow;
            t.supportRichText = true; t.raycastTarget = false;
            return t;
        }
        public static Button Btn(Transform parent, string label, int size, Color bg, Color fg, Action onClick)
        {
            var img = Img(parent, label, round, bg);
            var b = img.gameObject.AddComponent<Button>();
            var cb = b.colors; cb.pressedColor = new Color(0.8f, 0.8f, 0.8f); cb.highlightedColor = Color.white; cb.fadeDuration = 0.05f; b.colors = cb;
            b.onClick.AddListener(() => onClick());
            var t = Txt(img.transform, label, size, fg, TextAnchor.MiddleCenter, true);
            Fill(t.rectTransform, 8f);
            return b;
        }
        public static void SetLabel(Button b, string s) { b.GetComponentInChildren<Text>().text = s; }

        public static HoldButton Hold(Transform parent, string label, Color bg, float size, Vector2 anchor, Vector2 pos, Sprite icon = null, float iconRot = 0f)
        {
            var img = Img(parent, label, circle, bg);
            At(img.rectTransform, anchor, new Vector2(0.5f, 0.5f), pos, new Vector2(size, size));
            var h = img.gameObject.AddComponent<HoldButton>();
            if (icon != null)
            {
                var ic = Img(img.transform, "icon", icon, Ink);
                ic.raycastTarget = false;
                At(ic.rectTransform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(size * 0.42f, size * 0.42f));
                ic.rectTransform.localEulerAngles = new Vector3(0, 0, iconRot);
            }
            else
            {
                var t = Txt(img.transform, label, Mathf.RoundToInt(size * 0.2f), Ink, TextAnchor.MiddleCenter, true);
                Fill(t.rectTransform);
            }
            Color baseC = bg;
            h.onChange = on => { if (img != null) img.color = on ? new Color(Yellow.r, Yellow.g, Yellow.b, 0.9f) : baseC; };
            return h;
        }
    }
}
