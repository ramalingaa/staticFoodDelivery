using UnityEngine;

namespace Hyd3D
{
    // Checkpoint races: drive to each checkpoint in order, any route you like.
    public class RaceManager : MonoBehaviour
    {
        public enum Phase { None, Loading, Countdown, Running, Finished }
        public Phase phase;
        public RaceDef def;
        public float time, countdown;
        public int next;                       // index into def.points (1 = first checkpoint)
        Vector2[] cps;
        bool[] snapped;
        float[] cpY;
        Transform ring;
        const float TriggerRadius = 18f;

        public Vector2 NextPoint => cps != null && next < cps.Length ? cps[next] : Vector2.zero;
        public string NextName => def != null && next < def.points.Length ? def.points[next].name : "";
        public float NextDistance => (NextPoint - Game.I.car.pos).magnitude;

        public void Begin(RaceDef d)
        {
            def = d;
            int n = d.points.Length;
            cps = new Vector2[n]; snapped = new bool[n]; cpY = new float[n];
            for (int i = 0; i < n; i++) cps[i] = Geo.ToXZ(d.points[i].lat, d.points[i].lon);
            next = 1; time = 0f; phase = Phase.Loading;
            EnsureRing();
            ring.gameObject.SetActive(false);
            Game.I.Teleport(d.points[0], () =>
            {
                var car = Game.I.car;
                // face the first checkpoint along the road we were snapped to
                float bearing = Mathf.Atan2(cps[1].x - car.pos.x, cps[1].y - car.pos.y);
                if (Mathf.Abs(Mathf.DeltaAngle(car.yaw * Mathf.Rad2Deg, bearing * Mathf.Rad2Deg)) > 90f) car.yaw += Mathf.PI;
                car.frozen = true;
                countdown = 3f;
                phase = Phase.Countdown;
            });
        }

        public void Stop()
        {
            phase = Phase.None;
            if (ring != null) ring.gameObject.SetActive(false);
        }

        void EnsureRing()
        {
            if (ring != null) return;
            var g = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            Destroy(g.GetComponent<Collider>());
            g.name = "checkpoint";
            g.GetComponent<MeshRenderer>().sharedMaterial = WorldMaterials.Glow;
            g.GetComponent<MeshRenderer>().shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            g.transform.localScale = new Vector3(TriggerRadius * 1.6f, 14f, TriggerRadius * 1.6f);
            ring = g.transform;
        }

        void Update()
        {
            if (phase == Phase.None || phase == Phase.Finished || Game.I.paused) return;
            var car = Game.I.car;
            var world = Game.I.world;
            float dt = Time.deltaTime;

            if (phase == Phase.Countdown)
            {
                car.frozen = true;
                countdown -= dt;
                if (countdown <= 0f) { phase = Phase.Running; car.frozen = false; time = 0f; }
            }
            else if (phase == Phase.Running) time += dt;

            if (phase != Phase.Countdown && phase != Phase.Running) return;

            // snap the next checkpoint onto a real road once its area has loaded
            if (!snapped[next] && world.IsReadyAt(cps[next].x, cps[next].y))
            {
                var r = world.NearestRoad(cps[next].x, cps[next].y, 200f, 0f, true);
                if (r.found) { cps[next] = r.point; cpY[next] = r.y; }
                snapped[next] = true;
            }
            ring.gameObject.SetActive(snapped[next]);
            ring.position = new Vector3(cps[next].x, cpY[next] + 14f, cps[next].y);
            ring.Rotate(0f, 40f * dt, 0f);

            if (phase == Phase.Running && (cps[next] - car.pos).magnitude < TriggerRadius && Mathf.Abs(car.y - cpY[next]) < 6f)
            {
                next++;
                if (next >= cps.Length) Finish();
                else Game.I.ui.Toast("Checkpoint! Next: " + NextName);
            }
        }

        void Finish()
        {
            phase = Phase.Finished;
            ring.gameObject.SetActive(false);
            string key = "best." + def.name;
            float best = PlayerPrefs.GetFloat(key, 0f);
            bool record = best <= 0f || time < best;
            if (record) { PlayerPrefs.SetFloat(key, time); PlayerPrefs.Save(); }
            Game.I.car.frozen = true;
            Game.I.ui.ShowFinish(record ? "New best!" : "Finished",
                def.name + "\n<b>" + GameUI.FormatTime(time) + "</b>\n" + (record ? (best > 0f ? "Previous best " + GameUI.FormatTime(best) : "First run") : "Best " + GameUI.FormatTime(best)));
        }
    }
}
