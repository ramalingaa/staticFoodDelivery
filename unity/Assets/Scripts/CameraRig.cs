using UnityEngine;

namespace Hyd3D
{
    public class CameraRig : MonoBehaviour
    {
        public static readonly string[] Modes = { "Chase", "Far chase", "Bonnet", "Drone" };
        public int mode;
        public bool orbit;            // menu background: slow orbit around the car
        public Vehicle car;
        public TileStreamer world;
        public Camera cam;
        Vector3 pos;
        bool snap = true;
        float orbitAngle;

        public void Snap() { snap = true; }
        public void Cycle() { mode = (mode + 1) % Modes.Length; snap = true; }

        void LateUpdate()
        {
            if (car == null) return;
            float dt = Mathf.Min(Time.deltaTime, 0.05f);
            Vector3 c = new Vector3(car.pos.x, car.y, car.pos.y);
            Vector3 f = new Vector3(Mathf.Sin(car.yaw), 0f, Mathf.Cos(car.yaw));

            if (orbit)
            {
                orbitAngle += dt * 0.08f;
                var o = new Vector3(Mathf.Sin(orbitAngle), 0f, Mathf.Cos(orbitAngle));
                transform.position = c - o * 70f + Vector3.up * 38f;
                transform.rotation = Quaternion.LookRotation((c + Vector3.up * 8f) - transform.position);
                cam.fieldOfView = 55f;
                snap = true;
                return;
            }

            float v = Mathf.Abs(car.vF);
            float d, h, lookAhead = 5f, lookH = 1.3f;
            switch (mode)
            {
                case 0: d = 7.5f + v * 0.07f; h = 2.9f + v * 0.015f; break;
                case 1: d = 17f + v * 0.1f; h = 7.5f; break;
                case 2: d = -0.4f; h = 1.45f; lookAhead = 20f; break;
                default: d = 25f; h = 110f; lookAhead = 0f; lookH = 0f; break;
            }
            if (mode < 2 && car.y < 3f)
            {
                var cp = new Vector2(car.pos.x - f.x * d, car.pos.y - f.z * d);
                float frac = world.CamBlock(car.pos, cp);
                if (frac < 1f) d = Mathf.Max(2.5f, d * frac - 0.8f);
            }
            Vector3 target = c - f * d + Vector3.up * h;
            float k = snap || mode == 2 ? 1f : 1f - Mathf.Exp(-dt * (mode == 3 ? 3f : 6f));
            pos = Vector3.Lerp(pos, target, k);
            snap = false;
            Vector3 p = pos;
            if (car.shake > 0f) p += Random.insideUnitSphere * car.shake * 0.5f;
            transform.position = p;
            Vector3 look = c + f * lookAhead + Vector3.up * lookH;
            Vector3 dir = look - p;
            if (mode == 3) transform.rotation = Quaternion.LookRotation(dir, f);
            else if (dir.sqrMagnitude > 1e-4f) transform.rotation = Quaternion.LookRotation(dir);
            float fov = 60f + Mathf.Min(14f, v * 0.18f) + (Controls.Read().boost && v > 10f ? 6f : 0f);
            cam.fieldOfView = Mathf.Lerp(cam.fieldOfView, fov, Mathf.Min(1f, dt * 3f));
            car.transform.Find("body")?.gameObject.SetActive(mode != 2);
        }
    }
}
