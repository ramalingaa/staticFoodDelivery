using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.Networking;

namespace Hyd3D
{
    public enum TileState { Queued, Loading, Parsed, Ready, Error, Missing }

    public class TileRecord
    {
        public string key; public int ix, iy;
        public TileState state;
        public GameObject go;
        public TileData data;
        public Texture2D mini;
        public float retryAt; public int tries;
        public bool dead;
        public readonly List<long> cells = new List<long>(), scells = new List<long>();
        public readonly List<Mesh> meshes = new List<Mesh>();
    }

    public struct RoadHit { public bool found; public Vector2 point; public float yaw, y, dist; public string name; public int rank; }

    // Streams baked tiles around a focus point: disk cache -> CDN, parse on a worker thread, build meshes on the main thread.
    public class TileStreamer : MonoBehaviour
    {
        const float CG = 24f, SG = 48f;
        const int MaxConcurrent = 3;

        public int radius = 1;
        public Vector2 focus;
        public string status = "Starting";
        public bool manifestOk, manifestFailed;
        public readonly Dictionary<string, TileRecord> tiles = new Dictionary<string, TileRecord>();
        public readonly List<TileRecord> wanted = new List<TileRecord>();

        HashSet<string> available;
        readonly Dictionary<long, List<int>> collGrid = new Dictionary<long, List<int>>();
        readonly Dictionary<long, List<SegRef>> segGrid = new Dictionary<long, List<SegRef>>();
        readonly List<float[]> collArrays = new List<float[]>(); // index -> array, so grid entries stay small
        readonly Queue<TileRecord> toBuild = new Queue<TileRecord>();
        readonly RaycastHit[] hits = new RaycastHit[8];
        int loading;
        float tick;
        string cacheDir;

        struct SegRef { public TileRecord t; public int i; }

        void Awake()
        {
            cacheDir = Path.Combine(Application.persistentDataPath, "tiles-v1");
            Directory.CreateDirectory(cacheDir);
            StartCoroutine(LoadManifest());
        }

        [Serializable] class Manifest { public int v; public string format; public string built; public string[] tiles; }

        IEnumerator LoadManifest()
        {
            string local = Path.Combine(cacheDir, "manifest.json");
            string text = null;
            using (var req = UnityWebRequest.Get(GameConfig.TileBaseUrl + "manifest.json"))
            {
                req.timeout = 20;
                yield return req.SendWebRequest();
                if (req.result == UnityWebRequest.Result.Success) text = req.downloadHandler.text;
            }
            if (text != null)
            {
                try
                {
                    var m = JsonUtility.FromJson<Manifest>(text);
                    string prev = PlayerPrefs.GetString("tiles.built", "");
                    if (prev != m.built) { ClearCache(false); PlayerPrefs.SetString("tiles.built", m.built); PlayerPrefs.Save(); }
                    File.WriteAllText(local, text);
                }
                catch (Exception e) { Debug.LogWarning("manifest: " + e.Message); text = null; }
            }
            if (text == null && File.Exists(local)) text = File.ReadAllText(local); // offline: use cached copy
            if (text == null) { manifestFailed = true; status = "Can't reach the map server"; yield break; }
            var man = JsonUtility.FromJson<Manifest>(text);
            available = new HashSet<string>(man.tiles ?? new string[0]);
            manifestOk = true;
        }

        public void ClearCache(bool reloadNow)
        {
            try { foreach (var f in Directory.GetFiles(cacheDir)) if (!f.EndsWith("manifest.json")) File.Delete(f); }
            catch (Exception e) { Debug.LogWarning(e.Message); }
            if (reloadNow) { foreach (var t in new List<TileRecord>(tiles.Values)) Drop(t); }
        }

        void Update()
        {
            tick -= Time.unscaledDeltaTime;
            if (tick <= 0f) { tick = 0.35f; Plan(); }
            // build at most one tile per frame to avoid hitches
            if (toBuild.Count > 0)
            {
                var t = toBuild.Dequeue();
                if (!t.dead) Build(t);
            }
        }

        void Plan()
        {
            var c = Geo.TileAt(focus.x, focus.y);
            wanted.Clear();
            for (int dx = -radius; dx <= radius; dx++)
                for (int dy = -radius; dy <= radius; dy++)
                {
                    if (dx * dx + dy * dy > radius * radius + radius) continue;
                    int ix = c.x + dx, iy = c.y + dy;
                    if (!Geo.InBounds(ix, iy)) continue;
                    string k = Geo.Key(ix, iy);
                    if (!tiles.TryGetValue(k, out var t)) { t = new TileRecord { key = k, ix = ix, iy = iy, state = TileState.Queued }; tiles[k] = t; }
                    wanted.Add(t);
                }
            wanted.Sort((a, b) => DistTo(a).CompareTo(DistTo(b)));

            // unload far tiles
            float keep = (radius + 0.9f) * 1100f;
            var drop = new List<TileRecord>();
            foreach (var t in tiles.Values) if (!wanted.Contains(t) && DistTo(t) > keep && t.state != TileState.Loading) drop.Add(t);
            foreach (var t in drop) Drop(t);

            if (!manifestOk) return;
            foreach (var t in wanted)
            {
                if (t.state == TileState.Error && Time.unscaledTime > t.retryAt) t.state = TileState.Queued;
                if (t.state != TileState.Queued) continue;
                if (!available.Contains(t.key)) { t.state = TileState.Missing; continue; }
                if (loading >= MaxConcurrent) break;
                StartCoroutine(Load(t));
            }
            int ready = 0;
            foreach (var t in wanted) if (t.state == TileState.Ready || t.state == TileState.Missing) ready++;
            status = ready < wanted.Count ? "Loading map " + ready + "/" + wanted.Count : "";
        }

        float DistTo(TileRecord t)
        {
            var r = Geo.TileRect(t.ix, t.iy);
            float dx = Mathf.Max(r.xMin - focus.x, 0f, focus.x - r.xMax), dz = Mathf.Max(r.yMin - focus.y, 0f, focus.y - r.yMax);
            return Mathf.Sqrt(dx * dx + dz * dz);
        }

        IEnumerator Load(TileRecord t)
        {
            t.state = TileState.Loading;
            loading++;
            string path = Path.Combine(cacheDir, t.key + ".bin.gz");
            string mpath = Path.Combine(cacheDir, t.key + ".png");
            byte[] bytes = null, png = null;

            if (File.Exists(path))
            {
                var rd = Task.Run(() => File.ReadAllBytes(path));
                while (!rd.IsCompleted) yield return null;
                if (!rd.IsFaulted) bytes = rd.Result;
                if (File.Exists(mpath)) { try { png = File.ReadAllBytes(mpath); } catch (Exception) { png = null; } }
            }
            if (bytes == null)
            {
                using (var req = UnityWebRequest.Get(GameConfig.TileBaseUrl + "t/" + t.key + ".bin.gz"))
                {
                    req.timeout = 60;
                    yield return req.SendWebRequest();
                    if (req.result != UnityWebRequest.Result.Success) { Fail(t, req.error); yield break; }
                    bytes = req.downloadHandler.data;
                }
                var data = bytes;
                _ = Task.Run(() => { try { File.WriteAllBytes(path, data); } catch (Exception) { } });
            }
            if (png == null)
            {
                using (var req = UnityWebRequest.Get(GameConfig.TileBaseUrl + "m/" + t.key + ".png"))
                {
                    req.timeout = 30;
                    yield return req.SendWebRequest();
                    if (req.result == UnityWebRequest.Result.Success)
                    {
                        png = req.downloadHandler.data;
                        var pdata = png;
                        _ = Task.Run(() => { try { File.WriteAllBytes(mpath, pdata); } catch (Exception) { } });
                    }
                }
            }

            var bytesFinal = bytes;
            var parse = Task.Run(() => TileParser.Parse(bytesFinal));
            while (!parse.IsCompleted) yield return null;
            loading--;
            if (parse.IsFaulted)
            {
                try { File.Delete(path); } catch (Exception) { }
                Fail(t, "bad tile data", false);
                yield break;
            }
            if (t.dead) yield break;
            t.data = parse.Result;
            if (png != null)
            {
                var tex = new Texture2D(2, 2, TextureFormat.RGBA32, false);
                if (tex.LoadImage(png)) { tex.wrapMode = TextureWrapMode.Clamp; t.mini = tex; } else Destroy(tex);
            }
            t.state = TileState.Parsed;
            toBuild.Enqueue(t);
        }

        void Fail(TileRecord t, string why, bool decLoading = true)
        {
            if (decLoading) loading--;
            t.tries++;
            t.state = TileState.Error;
            t.retryAt = Time.unscaledTime + Mathf.Min(60f, 6f * t.tries);
            status = "Map download failed, retrying (" + why + ")";
        }

        void Build(TileRecord t)
        {
            var d = t.data;
            var root = new GameObject("tile " + t.key);
            root.transform.SetParent(transform, false);
            root.transform.position = new Vector3(d.origin.x, 0f, d.origin.y);
            foreach (var g in d.groups)
            {
                if (g.pos.Length == 0) continue;
                var m = new Mesh { name = t.key + "_" + g.id };
                m.indexFormat = g.pos.Length > 65000 ? UnityEngine.Rendering.IndexFormat.UInt32 : UnityEngine.Rendering.IndexFormat.UInt16;
                m.vertices = g.pos;
                m.normals = g.nor;
                m.colors32 = g.col;
                if (g.uv != null) m.uv = g.uv;
                m.triangles = g.idx;
                m.RecalculateBounds();
                t.meshes.Add(m);

                var go = new GameObject(g.id.ToString());
                go.transform.SetParent(root.transform, false);
                go.AddComponent<MeshFilter>().sharedMesh = m;
                var mr = go.AddComponent<MeshRenderer>();
                mr.sharedMaterial = WorldMaterials.For(g.id);
                bool caster = g.id == Group.Walls || g.id == Group.Solid || g.id == Group.Deck;
                mr.shadowCastingMode = caster ? UnityEngine.Rendering.ShadowCastingMode.On : UnityEngine.Rendering.ShadowCastingMode.Off;
                mr.receiveShadows = true;
                mr.lightProbeUsage = UnityEngine.Rendering.LightProbeUsage.Off;
                mr.reflectionProbeUsage = UnityEngine.Rendering.ReflectionProbeUsage.Off;
                if (g.id == Group.Deck)
                {
                    go.layer = GameConfig.DeckLayer;
                    go.AddComponent<MeshCollider>().sharedMesh = m;
                }
                else m.UploadMeshData(true); // free the CPU copy
                go.isStatic = true;
            }
            t.go = root;

            // spatial hashes
            int ci = collArrays.Count;
            collArrays.Add(d.coll);
            var c = d.coll;
            for (int i = 0; i < c.Length; i += 4)
            {
                int a = Mathf.FloorToInt(Mathf.Min(c[i], c[i + 2]) / CG), b = Mathf.FloorToInt(Mathf.Max(c[i], c[i + 2]) / CG);
                int e = Mathf.FloorToInt(Mathf.Min(c[i + 1], c[i + 3]) / CG), f = Mathf.FloorToInt(Mathf.Max(c[i + 1], c[i + 3]) / CG);
                for (int x = a; x <= b; x++)
                    for (int z = e; z <= f; z++)
                    {
                        long k = Cell(x, z);
                        if (!collGrid.TryGetValue(k, out var l)) collGrid[k] = l = new List<int>();
                        l.Add(ci); l.Add(i);
                        t.cells.Add(k);
                    }
            }
            var s = d.segs;
            var seen = new HashSet<long>();
            for (int i = 0, j = 0; i < s.Length; i += 7, j++)
            {
                float len = Mathf.Sqrt((s[i + 2] - s[i]) * (s[i + 2] - s[i]) + (s[i + 3] - s[i + 1]) * (s[i + 3] - s[i + 1]));
                int n = Mathf.Max(1, Mathf.CeilToInt(len / (SG / 2f)));
                seen.Clear();
                for (int q = 0; q <= n; q++)
                {
                    float px = s[i] + (s[i + 2] - s[i]) * q / n, pz = s[i + 1] + (s[i + 3] - s[i + 1]) * q / n;
                    long k = Cell(Mathf.FloorToInt(px / SG), Mathf.FloorToInt(pz / SG));
                    if (!seen.Add(k)) continue;
                    if (!segGrid.TryGetValue(k, out var l)) segGrid[k] = l = new List<SegRef>();
                    l.Add(new SegRef { t = t, i = j });
                    t.scells.Add(k);
                }
            }
            t.state = TileState.Ready;
        }

        void Drop(TileRecord t)
        {
            t.dead = true;
            if (t.go != null) Destroy(t.go);
            foreach (var m in t.meshes) Destroy(m);
            t.meshes.Clear();
            if (t.mini != null) Destroy(t.mini);
            if (t.data != null)
            {
                int ci = collArrays.IndexOf(t.data.coll);
                foreach (var k in t.cells)
                {
                    if (!collGrid.TryGetValue(k, out var l)) continue;
                    for (int i = l.Count - 2; i >= 0; i -= 2) if (l[i] == ci) l.RemoveRange(i, 2);
                    if (l.Count == 0) collGrid.Remove(k);
                }
                if (ci >= 0) collArrays[ci] = null; // keep indices stable
                foreach (var k in t.scells)
                {
                    if (!segGrid.TryGetValue(k, out var l)) continue;
                    l.RemoveAll(r => r.t == t);
                    if (l.Count == 0) segGrid.Remove(k);
                }
            }
            tiles.Remove(t.key);
        }

        static long Cell(int x, int z) => ((long)x << 32) ^ (uint)z;

        // Permanent collision walls (hand-built landmarks).
        public void AddStaticWalls(float[] c)
        {
            int ci = collArrays.Count;
            collArrays.Add(c);
            for (int i = 0; i < c.Length; i += 4)
            {
                int a = Mathf.FloorToInt(Mathf.Min(c[i], c[i + 2]) / CG), b = Mathf.FloorToInt(Mathf.Max(c[i], c[i + 2]) / CG);
                int e = Mathf.FloorToInt(Mathf.Min(c[i + 1], c[i + 3]) / CG), f = Mathf.FloorToInt(Mathf.Max(c[i + 1], c[i + 3]) / CG);
                for (int x = a; x <= b; x++)
                    for (int z = e; z <= f; z++)
                    {
                        long k = Cell(x, z);
                        if (!collGrid.TryGetValue(k, out var l)) collGrid[k] = l = new List<int>();
                        l.Add(ci); l.Add(i);
                    }
            }
        }

        // ---------------- queries ----------------
        public bool IsReadyAt(float x, float z)
        {
            var c = Geo.TileAt(x, z);
            return tiles.TryGetValue(Geo.Key(c.x, c.y), out var t) && (t.state == TileState.Ready || t.state == TileState.Missing);
        }

        public float ReadyFraction()
        {
            if (wanted.Count == 0) return 0f;
            int r = 0;
            foreach (var t in wanted) if (t.state == TileState.Ready || t.state == TileState.Missing) r++;
            return (float)r / wanted.Count;
        }

        // Push a circle out of building walls. Returns the strongest impact speed.
        public float Collide(ref Vector2 p, ref Vector2 v, float r)
        {
            float impact = 0f;
            int a = Mathf.FloorToInt((p.x - r) / CG), b = Mathf.FloorToInt((p.x + r) / CG);
            int c = Mathf.FloorToInt((p.y - r) / CG), d = Mathf.FloorToInt((p.y + r) / CG);
            for (int i = a; i <= b; i++)
                for (int j = c; j <= d; j++)
                {
                    if (!collGrid.TryGetValue(Cell(i, j), out var l)) continue;
                    for (int k = 0; k < l.Count; k += 2)
                    {
                        var s = collArrays[l[k]];
                        if (s == null) continue;
                        int o = l[k + 1];
                        float ax = s[o], az = s[o + 1], dx = s[o + 2] - ax, dz = s[o + 3] - az;
                        float L = dx * dx + dz * dz; if (L < 1e-6f) continue;
                        float u = Mathf.Clamp01(((p.x - ax) * dx + (p.y - az) * dz) / L);
                        float px = p.x - ax - dx * u, pz = p.y - az - dz * u;
                        float dd = Mathf.Sqrt(px * px + pz * pz);
                        if (dd >= r || dd < 1e-4f) continue;
                        float nx = px / dd, nz = pz / dd;
                        p.x += nx * (r - dd); p.y += nz * (r - dd);
                        float vn = v.x * nx + v.y * nz;
                        if (vn < 0f)
                        {
                            v.x -= nx * vn * 1.3f; v.y -= nz * vn * 1.3f; v *= 0.9f;
                            impact = Mathf.Max(impact, -vn);
                        }
                    }
                }
            return impact;
        }

        // Fraction along car->camera where the first wall is hit (1 = clear).
        public float CamBlock(Vector2 from, Vector2 to)
        {
            float best = 1f;
            float rx = to.x - from.x, rz = to.y - from.y;
            int a = Mathf.FloorToInt(Mathf.Min(from.x, to.x) / CG), b = Mathf.FloorToInt(Mathf.Max(from.x, to.x) / CG);
            int c = Mathf.FloorToInt(Mathf.Min(from.y, to.y) / CG), d = Mathf.FloorToInt(Mathf.Max(from.y, to.y) / CG);
            for (int i = a; i <= b; i++)
                for (int j = c; j <= d; j++)
                {
                    if (!collGrid.TryGetValue(Cell(i, j), out var l)) continue;
                    for (int k = 0; k < l.Count; k += 2)
                    {
                        var s = collArrays[l[k]];
                        if (s == null) continue;
                        int o = l[k + 1];
                        float sx = s[o + 2] - s[o], sz = s[o + 3] - s[o + 1];
                        float den = rx * sz - rz * sx;
                        if (Mathf.Abs(den) < 1e-9f) continue;
                        float qx = s[o] - from.x, qz = s[o + 1] - from.y;
                        float tt = (qx * sz - qz * sx) / den, uu = (qx * rz - qz * rx) / den;
                        if (tt > 0f && tt < best && uu >= 0f && uu <= 1f) best = tt;
                    }
                }
            return best;
        }

        // Height of the highest flyover/metro deck under (x, z) that is not above the car; 0 = ground.
        public float GroundAt(float x, float z, float y)
        {
            int n = Physics.RaycastNonAlloc(new Vector3(x, y + 2.2f, z), Vector3.down, hits, 60f, 1 << GameConfig.DeckLayer, QueryTriggerInteraction.Ignore);
            float best = 0f;
            for (int i = 0; i < n; i++) if (hits[i].normal.y > 0.5f && hits[i].point.y > best) best = hits[i].point.y;
            return best;
        }

        public RoadHit NearestRoad(float x, float z, float rad, float atY, bool preferMajor = true)
        {
            var best = new RoadHit();
            float bs = float.MaxValue;
            int a = Mathf.FloorToInt((x - rad) / SG), b = Mathf.FloorToInt((x + rad) / SG);
            int c = Mathf.FloorToInt((z - rad) / SG), d = Mathf.FloorToInt((z + rad) / SG);
            for (int i = a; i <= b; i++)
                for (int j = c; j <= d; j++)
                {
                    if (!segGrid.TryGetValue(Cell(i, j), out var l)) continue;
                    foreach (var r in l)
                    {
                        var s = r.t.data.segs; int o = r.i * 7;
                        float ax = s[o], az = s[o + 1], dx = s[o + 2] - ax, dz = s[o + 3] - az;
                        float L = dx * dx + dz * dz; if (L < 1e-6f) continue;
                        float u = Mathf.Clamp01(((x - ax) * dx + (z - az) * dz) / L);
                        float px = ax + dx * u, pz = az + dz * u;
                        float dist = Mathf.Sqrt((x - px) * (x - px) + (z - pz) * (z - pz));
                        if (dist > rad) continue;
                        float y = s[o + 4] + (s[o + 5] - s[o + 4]) * u;
                        int rank = r.t.data.rank[r.i];
                        float score = dist + (preferMajor && rank < 3 ? 40f : 0f) + (Mathf.Abs(y - atY) > 3f ? 80f : 0f);
                        if (score < bs)
                        {
                            bs = score;
                            best.found = true; best.point = new Vector2(px, pz); best.y = y; best.dist = dist; best.rank = rank;
                            best.yaw = Mathf.Atan2(dx, dz);
                            int ni = r.t.data.nameIdx[r.i];
                            best.name = ni < r.t.data.names.Length ? r.t.data.names[ni] : "";
                        }
                    }
                }
            return best;
        }
    }
}
