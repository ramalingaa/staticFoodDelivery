using UnityEngine;

namespace Hyd3D
{
    // All materials are made at runtime from the shaders in Assets/Resources/Shaders (Resources keeps them in builds).
    public static class WorldMaterials
    {
        public static Material Walls, Solid, RoadMarked, RoadPlain, Deck, Water, Green, Ground, Glow, Sky;
        static Shader lit;
        public static Texture2D WindowTex, LitTex, RoadTex, GroundTex;

        public static void Init()
        {
            lit = Shader.Find("Hyd/Lit");
            if (lit == null) { Debug.LogError("Hyd/Lit shader missing"); lit = Shader.Find("Diffuse"); }
            WindowTex = MakeWindows(false);
            LitTex = MakeWindows(true);
            RoadTex = MakeRoad();
            GroundTex = MakeGround();

            Walls = Lit(Color.white, true, WindowTex);
            Walls.SetTexture("_EmissionMap", LitTex);
            Solid = Lit(Color.white, true, null);
            RoadMarked = Lit(Color.white, true, RoadTex); SetOffset(RoadMarked, -2, -4);
            RoadPlain = Lit(Color.white, true, null); SetOffset(RoadPlain, -1, -2);
            Deck = Lit(Color.white, true, null);
            Water = Lit(Color.white, true, null); Water.SetFloat("_Gloss", 0.8f); Water.SetColor("_SpecColor", new Color(0.62f, 0.79f, 0.91f)); SetOffset(Water, -1, -1);
            Green = Lit(Color.white, true, null); SetOffset(Green, -0.5f, -1);
            Ground = Lit(Color.white, false, GroundTex);

            var glow = Shader.Find("Hyd/Glow");
            Glow = new Material(glow != null ? glow : lit) { color = new Color(1f, 0.78f, 0.05f, 0.55f) };
            var sky = Shader.Find("Hyd/Sky");
            Sky = new Material(sky != null ? sky : lit);
        }

        public static Material Lit(Color c, bool vertexColour, Texture tex)
        {
            var m = new Material(lit);
            m.SetColor("_Color", c);
            m.SetFloat("_UseVC", vertexColour ? 1f : 0f);
            if (tex != null) m.SetTexture("_MainTex", tex);
            m.SetFloat("_Emission", 0f);
            m.SetFloat("_Gloss", 0f);
            return m;
        }
        public static Material For(Group g)
        {
            switch (g)
            {
                case Group.Walls: return Walls;
                case Group.RoadMarked: return RoadMarked;
                case Group.RoadPlain: return RoadPlain;
                case Group.Deck: return Deck;
                case Group.Water: return Water;
                case Group.Green: return Green;
                default: return Solid;
            }
        }
        static void SetOffset(Material m, float f, float u) { m.SetFloat("_OffsetF", f); m.SetFloat("_OffsetU", u); }

        static Texture2D NewTex(int w, int h)
        {
            var t = new Texture2D(w, h, TextureFormat.RGBA32, true);
            t.wrapMode = TextureWrapMode.Repeat;
            t.filterMode = FilterMode.Trilinear;
            t.anisoLevel = 4;
            return t;
        }

        // 8x8 window cells; the pipeline maps one cell to 3.5 m x 3.2 m of wall.
        static Texture2D MakeWindows(bool lit)
        {
            const int S = 256, C = 32;
            var t = NewTex(S, S);
            var px = new Color32[S * S];
            var rnd = new System.Random(lit ? 7 : 3);
            var wall = new Color32(255, 255, 255, 255);
            var glass = new Color32(95, 111, 124, 255);
            var glassTop = new Color32(142, 161, 174, 255);
            var black = new Color32(0, 0, 0, 255);
            for (int cy = 0; cy < 8; cy++)
                for (int cx = 0; cx < 8; cx++)
                {
                    bool on = rnd.NextDouble() < 0.42;
                    var warm = rnd.NextDouble() < 0.7 ? new Color32(255, 213, 138, 255) : new Color32(207, 228, 255, 255);
                    for (int y = 0; y < C; y++)
                        for (int x = 0; x < C; x++)
                        {
                            bool win = x >= 8 && x < 24 && y >= 9 && y < 24;
                            Color32 c;
                            if (lit) c = win && on ? warm : black;
                            else if (win) c = y >= 21 ? glassTop : glass;
                            else c = y < 2 ? new Color32(236, 236, 236, 255) : wall;
                            px[(cy * C + y) * S + cx * C + x] = c;
                        }
                }
            t.SetPixels32(px);
            t.Apply(true);
            return t;
        }

        static Texture2D MakeRoad()
        {
            const int W = 32, H = 128;
            var t = NewTex(W, H);
            var px = new Color32[W * H];
            var rnd = new System.Random(11);
            for (int y = 0; y < H; y++)
                for (int x = 0; x < W; x++)
                {
                    int g = 90 + rnd.Next(-6, 7);
                    var c = new Color32((byte)g, (byte)(g + 2), (byte)(g + 7), 255);
                    bool edge = x == 1 || x == W - 2;
                    bool dash = (x == W / 2 - 1 || x == W / 2) && y < H / 2;
                    if (edge || dash) c = new Color32(232, 230, 223, 255);
                    px[y * W + x] = c;
                }
            t.SetPixels32(px);
            t.Apply(true);
            return t;
        }

        static Texture2D MakeGround()
        {
            const int S = 128;
            var t = NewTex(S, S);
            var px = new Color32[S * S];
            var rnd = new System.Random(5);
            for (int i = 0; i < px.Length; i++)
            {
                int d = rnd.Next(-10, 11);
                px[i] = new Color32((byte)(203 + d), (byte)(184 + d), (byte)(148 + d), 255);
            }
            for (int k = 0; k < 500; k++)
            {
                int cx = rnd.Next(S), cy = rnd.Next(S), r = rnd.Next(1, 4);
                bool green = rnd.NextDouble() < 0.35;
                for (int y = -r; y <= r; y++)
                    for (int x = -r; x <= r; x++)
                    {
                        int ix = (cx + x + S) % S, iy = (cy + y + S) % S;
                        var p = px[iy * S + ix];
                        px[iy * S + ix] = green ? new Color32((byte)(p.r - 25), (byte)(p.g - 8), (byte)(p.b - 30), 255) : new Color32((byte)(p.r - 14), (byte)(p.g - 14), (byte)(p.b - 12), 255);
                    }
            }
            t.SetPixels32(px);
            t.Apply(true);
            return t;
        }
    }
}
