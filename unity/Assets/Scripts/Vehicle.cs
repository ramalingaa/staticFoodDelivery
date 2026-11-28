using System.Collections.Generic;
using UnityEngine;

namespace Hyd3D
{
    public struct ControlState { public float throttle, brake, steer; public bool handbrake, boost; }

    public class VehicleSpec
    {
        public string name;
        public float acc, brake, max, rev, boost, grip, steer, wheelbase, radius, roll;
    }

    // Arcade bicycle-model car (same model as the web prototype), in Unity's frame: yaw 0 = north (+z), positive = right turn.
    public class Vehicle : MonoBehaviour
    {
        public static readonly VehicleSpec Car = new VehicleSpec { name = "Car", acc = 17, brake = 32, max = 46, rev = 9, boost = 1.35f, grip = 7, steer = 0.6f, wheelbase = 2.7f, radius = 1.7f, roll = 0.035f };
        public static readonly VehicleSpec Auto = new VehicleSpec { name = "Auto rickshaw", acc = 8, brake = 18, max = 19, rev = 5, boost = 1.18f, grip = 5.5f, steer = 0.65f, wheelbase = 2.0f, radius = 1.3f, roll = 0.09f };

        public VehicleSpec spec = Car;
        public Vector2 pos, vel;
        public float y, gy, vy, yaw, steer, vF, yawRate, slip, shake;
        public bool frozen = true;
        public Light headlight;

        Transform body;
        readonly List<Wheel> wheels = new List<Wheel>();
        class Wheel { public Transform pivot, spin; public bool front; public float radius; }

        public void SetModel(bool auto)
        {
            spec = auto ? Auto : Car;
            foreach (Transform c in transform) if (headlight == null || c != headlight.transform) Destroy(c.gameObject);
            wheels.Clear();
            body = new GameObject("body").transform;
            body.SetParent(transform, false);
            if (auto) BuildAuto(); else BuildCar();
            if (headlight == null)
            {
                var hl = new GameObject("headlight").AddComponent<Light>();
                hl.type = LightType.Spot; hl.range = 90f; hl.spotAngle = 60f; hl.color = new Color(1f, 0.95f, 0.8f);
                hl.shadows = LightShadows.None; hl.intensity = 0f;
                hl.transform.SetParent(transform, false);
                hl.transform.localPosition = new Vector3(0, 1.1f, 1.8f);
                hl.transform.localRotation = Quaternion.Euler(8f, 0, 0);
                headlight = hl;
            }
        }

        // ---------- models (built facing +z) ----------
        static readonly Dictionary<Color, Material> mats = new Dictionary<Color, Material>();
        static Material Mat(Color c)
        {
            if (!mats.TryGetValue(c, out var m)) { m = WorldMaterials.Lit(c, false, null); mats[c] = m; }
            return m;
        }
        Transform Box(Transform parent, Vector3 pos, Vector3 size, Color c)
        {
            var g = GameObject.CreatePrimitive(PrimitiveType.Cube);
            Destroy(g.GetComponent<Collider>());
            g.transform.SetParent(parent, false);
            g.transform.localPosition = pos; g.transform.localScale = size;
            g.GetComponent<MeshRenderer>().sharedMaterial = Mat(c);
            return g.transform;
        }
        void AddWheel(Vector3 at, float r, float w, bool front)
        {
            var pivot = new GameObject("wheel").transform; pivot.SetParent(transform, false); pivot.localPosition = at;
            var spin = new GameObject("spin").transform; spin.SetParent(pivot, false);
            var g = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            Destroy(g.GetComponent<Collider>());
            g.transform.SetParent(spin, false);
            g.transform.localRotation = Quaternion.Euler(0, 0, 90);
            g.transform.localScale = new Vector3(r * 2, w / 2, r * 2);
            g.GetComponent<MeshRenderer>().sharedMaterial = Mat(new Color(0.1f, 0.1f, 0.1f));
            wheels.Add(new Wheel { pivot = pivot, spin = spin, front = front, radius = r });
        }
        void BuildCar()
        {
            var paint = new Color(0.77f, 0.13f, 0.18f);
            Box(body, new Vector3(0, 0.72f, 0), new Vector3(1.9f, 0.62f, 4.3f), paint);
            Box(body, new Vector3(0, 1.3f, -0.25f), new Vector3(1.62f, 0.56f, 2.1f), new Color(0.14f, 0.19f, 0.23f));
            Box(body, new Vector3(0, 1.6f, -0.3f), new Vector3(1.58f, 0.08f, 1.9f), paint);
            foreach (float s in new[] { -0.65f, 0.65f })
            {
                var h = Box(body, new Vector3(s, 0.82f, 2.16f), new Vector3(0.42f, 0.16f, 0.05f), new Color(1f, 0.97f, 0.85f));
                h.GetComponent<MeshRenderer>().sharedMaterial.SetFloat("_Emission", 0f);
                Box(body, new Vector3(s, 0.85f, -2.16f), new Vector3(0.42f, 0.14f, 0.05f), new Color(0.6f, 0.05f, 0.05f));
            }
            AddWheel(new Vector3(-0.92f, 0.36f, 1.35f), 0.36f, 0.26f, true);
            AddWheel(new Vector3(0.92f, 0.36f, 1.35f), 0.36f, 0.26f, true);
            AddWheel(new Vector3(-0.92f, 0.36f, -1.35f), 0.36f, 0.26f, false);
            AddWheel(new Vector3(0.92f, 0.36f, -1.35f), 0.36f, 0.26f, false);
        }
        void BuildAuto()
        {
            var green = new Color(0.18f, 0.49f, 0.2f); var yellow = new Color(0.95f, 0.77f, 0.05f); var black = new Color(0.11f, 0.11f, 0.11f);
            Box(body, new Vector3(0, 0.62f, 0), new Vector3(1.35f, 0.55f, 2.6f), green);
            Box(body, new Vector3(0, 0.95f, 1.25f), new Vector3(0.9f, 0.9f, 0.5f), green);
            Box(body, new Vector3(0, 0.95f, 0), new Vector3(1.37f, 0.18f, 2.62f), yellow);
            Box(body, new Vector3(0, 1.82f, -0.15f), new Vector3(1.42f, 0.12f, 2.3f), black);
            Box(body, new Vector3(0, 1.35f, -1.25f), new Vector3(1.42f, 0.95f, 0.1f), black);
            foreach (var p in new[] { new Vector2(-0.68f, 0.95f), new Vector2(0.68f, 0.95f), new Vector2(-0.68f, -1.2f), new Vector2(0.68f, -1.2f) })
                Box(body, new Vector3(p.x, 1.35f, p.y), new Vector3(0.06f, 0.85f, 0.06f), black);
            Box(body, new Vector3(0, 1.15f, 1.52f), new Vector3(0.26f, 0.26f, 0.08f), new Color(1f, 0.97f, 0.85f));
            AddWheel(new Vector3(0, 0.3f, 1.2f), 0.3f, 0.18f, true);
            AddWheel(new Vector3(-0.62f, 0.3f, -0.9f), 0.3f, 0.18f, false);
            AddWheel(new Vector3(0.62f, 0.3f, -0.9f), 0.3f, 0.18f, false);
        }

        // ---------- physics ----------
        public void Step(float dt, ControlState c, TileStreamer w)
        {
            if (frozen) return;
            var sp = spec;
            float sy = Mathf.Sin(yaw), cy = Mathf.Cos(yaw);
            var f = new Vector2(sy, cy); var r = new Vector2(cy, -sy);
            float fwd = Vector2.Dot(vel, f), side = Vector2.Dot(vel, r);
            float max = sp.max * (c.boost ? sp.boost : 1f);
            float a = 0f;
            if (c.throttle > 0.01f) a = fwd < -0.5f ? sp.brake * c.throttle : sp.acc * (c.boost ? 1.5f : 1f) * Mathf.Max(0.1f, 1f - (fwd / max) * (fwd / max)) * c.throttle;
            else if (c.brake > 0.01f) a = fwd > 0.5f ? -sp.brake * c.brake : -sp.acc * 0.7f * Mathf.Max(0f, 1f + fwd / sp.rev) * c.brake;
            bool air = y > gy + 0.25f;
            if (!air) fwd += a * dt;
            fwd -= fwd * (0.12f + 0.0012f * Mathf.Abs(fwd)) * dt;
            if (c.throttle < 0.01f && c.brake < 0.01f && Mathf.Abs(fwd) < 0.4f) fwd = 0f;
            if (c.handbrake) fwd -= fwd * 1.2f * dt;
            fwd = Mathf.Min(fwd, max);

            float target = Mathf.Clamp(c.steer, -1f, 1f);
            steer += (target - steer) * Mathf.Min(1f, dt * (Mathf.Abs(target) > 0.01f ? 4f : 7f));
            float sa = steer * sp.steer / (1f + Mathf.Abs(fwd) / 16f);
            yawRate = fwd / sp.wheelbase * Mathf.Tan(sa) * (c.handbrake ? 1.45f : 1f);
            if (!air) yaw += yawRate * dt;
            side *= Mathf.Exp(-(c.handbrake ? 0.9f : sp.grip) * dt);

            sy = Mathf.Sin(yaw); cy = Mathf.Cos(yaw);
            vel = new Vector2(sy, cy) * fwd + new Vector2(cy, -sy) * side;
            pos += vel * dt;
            slip = Mathf.Abs(side); vF = fwd;

            if (y < 3f)
                for (int it = 0; it < 2; it++)
                {
                    float imp = w.Collide(ref pos, ref vel, sp.radius);
                    if (imp > 6f) shake = Mathf.Min(1f, imp / 25f);
                }

            gy = w.GroundAt(pos.x, pos.y, y);
            if (y > gy + 0.05f) { vy -= 22f * dt; y += vy * dt; if (y <= gy) { if (vy < -8f) shake = 0.5f; y = gy; vy = 0f; } }
            else if (gy - y < 2f) { vy = 0f; y = gy; }
            shake = Mathf.Max(0f, shake - dt * 2f);
        }

        public void Place(Vector2 p, float height, float heading)
        {
            pos = p; y = height; gy = height; vy = 0f; yaw = heading; vel = Vector2.zero; vF = 0f; steer = 0f;
        }

        void LateUpdate()
        {
            transform.position = new Vector3(pos.x, y, pos.y);
            transform.rotation = Quaternion.Euler(Mathf.Clamp(-vy * 0.6f, -6f, 6f), yaw * Mathf.Rad2Deg, 0f);
            if (body != null)
                body.localRotation = Quaternion.Euler(0f, 0f, Mathf.Clamp(yawRate * Mathf.Abs(vF) * spec.roll * 6f, -7f, 7f));
            foreach (var wh in wheels)
            {
                wh.spin.Rotate(Vector3.right, vF * Time.deltaTime / wh.radius * Mathf.Rad2Deg, Space.Self);
                if (wh.front) wh.pivot.localRotation = Quaternion.Euler(0f, steer * spec.steer * Mathf.Rad2Deg, 0f);
            }
        }
    }
}
