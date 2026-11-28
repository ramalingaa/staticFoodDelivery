using System;
using UnityEngine;

namespace Hyd3D
{
    // Boots the whole game from an empty scene and owns the top-level state.
    public class Game : MonoBehaviour
    {
        public static Game I;
        public static readonly string[] TimeNames = { "Day", "Evening", "Night" };

        public TileStreamer world;
        public Vehicle car;
        public CameraRig rig;
        public GameUI ui;
        public RaceManager race;
        EngineAudio engine;

        public enum Mode { Menu, Drive }
        public Mode mode = Mode.Menu;
        public bool paused;
        public int quality, timeOfDay;
        public bool sound = true, auto;

        Camera cam;
        Light sun;
        Transform ground, sky;
        bool spawning;
        Vector2 spawnAt;
        float spawnSince;
        Action onSpawned;
        public bool Spawning => spawning;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void Boot()
        {
            if (I == null) new GameObject("Hyderabad3D").AddComponent<Game>();
        }

        void Awake()
        {
            I = this;
            DontDestroyOnLoad(gameObject);
            Screen.sleepTimeout = SleepTimeout.NeverSleep;
            Screen.autorotateToPortrait = false; Screen.autorotateToPortraitUpsideDown = false;
            Screen.autorotateToLandscapeLeft = true; Screen.autorotateToLandscapeRight = true;
            Screen.orientation = ScreenOrientation.AutoRotation;
            Input.multiTouchEnabled = true;
            foreach (var c in FindObjectsByType<Camera>(FindObjectsSortMode.None)) Destroy(c.gameObject);
            foreach (var l in FindObjectsByType<Light>(FindObjectsSortMode.None)) Destroy(l.gameObject);

            quality = PlayerPrefs.GetInt("quality", DefaultQuality());
            timeOfDay = PlayerPrefs.GetInt("time", 0);
            sound = PlayerPrefs.GetInt("sound", 1) == 1;
            auto = PlayerPrefs.GetInt("auto", 0) == 1;
            Controls.tilt = PlayerPrefs.GetInt("tilt", 0) == 1;

            WorldMaterials.Init();
            UIKit.Init();

            cam = new GameObject("Camera").AddComponent<Camera>();
            cam.gameObject.AddComponent<AudioListener>();
            cam.nearClipPlane = 0.5f;
            cam.clearFlags = CameraClearFlags.SolidColor;
            rig = cam.gameObject.AddComponent<CameraRig>();
            rig.cam = cam;

            sun = new GameObject("Sun").AddComponent<Light>();
            sun.type = LightType.Directional;
            sun.shadowBias = 0.05f; sun.shadowNormalBias = 0.6f;

            var g = GameObject.CreatePrimitive(PrimitiveType.Quad);
            Destroy(g.GetComponent<Collider>());
            g.name = "Ground";
            g.transform.rotation = Quaternion.Euler(90f, 0f, 0f);
            g.transform.localScale = new Vector3(8000f, 8000f, 1f);
            var gm = WorldMaterials.Ground;
            gm.mainTextureScale = new Vector2(8000f / 64f, 8000f / 64f);
            g.GetComponent<MeshRenderer>().sharedMaterial = gm;
            g.GetComponent<MeshRenderer>().shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            ground = g.transform;

            var s = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            Destroy(s.GetComponent<Collider>());
            s.name = "Sky";
            s.GetComponent<MeshRenderer>().sharedMaterial = WorldMaterials.Sky;
            s.GetComponent<MeshRenderer>().shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            s.GetComponent<MeshRenderer>().receiveShadows = false;
            sky = s.transform;

            world = new GameObject("World").AddComponent<TileStreamer>();
            car = new GameObject("Vehicle").AddComponent<Vehicle>();
            car.SetModel(auto);
            engine = car.gameObject.AddComponent<EngineAudio>();
            engine.SetVoice(auto);
            rig.car = car; rig.world = world;
            Landmarks.Build(transform, world);
            race = gameObject.AddComponent<RaceManager>();

            ApplyQuality();
            ApplyTime();
            ui = gameObject.AddComponent<GameUI>();
            ui.Build();

            OpenMenu();
            Teleport(Geo.Places[0], null);
        }

        static int DefaultQuality()
        {
            if (SystemInfo.systemMemorySize < 3500 || SystemInfo.graphicsMemorySize < 1024) return 0;
            return SystemInfo.systemMemorySize > 7000 ? 2 : 1;
        }

        // ---------------- flow ----------------
        public void OpenMenu()
        {
            race.Stop();
            mode = Mode.Menu; paused = false;
            rig.orbit = true;
            car.frozen = true;
            ui?.ShowMenu();
        }
        public void StartFreeRoam()
        {
            race.Stop();
            mode = Mode.Drive; paused = false;
            rig.orbit = false; rig.Snap();
            if (!spawning) car.frozen = false;
            ui.ShowHud();
        }
        public void StartRace(RaceDef d)
        {
            mode = Mode.Drive; paused = false;
            rig.orbit = false; rig.Snap();
            ui.ShowHud();
            race.Begin(d);
        }
        public void SetPaused(bool p)
        {
            paused = p;
            if (p) ui.ShowPause(); else ui.ShowHud();
        }

        public void Teleport(Place p, Action done)
        {
            spawnAt = Geo.ToXZ(p.lat, p.lon);
            car.Place(spawnAt, 0f, car.yaw);
            car.frozen = true;
            spawning = true; spawnSince = Time.time;
            onSpawned = done;
            world.focus = spawnAt;
            rig.Snap();
            if (mode == Mode.Drive && ui != null) ui.Toast("Heading to " + p.name);
        }

        public void Respawn()
        {
            var r = world.NearestRoad(car.pos.x, car.pos.y, 400f, 0f);
            if (!r.found) { ui.Toast("No road loaded here yet"); return; }
            float yaw = r.yaw;
            if (Mathf.Abs(Mathf.DeltaAngle(yaw * Mathf.Rad2Deg, car.yaw * Mathf.Rad2Deg)) > 90f) yaw += Mathf.PI;
            car.Place(r.point, r.y > 1f ? r.y : 0f, yaw);
            rig.Snap();
        }

        void Update()
        {
            float dt = Mathf.Min(Time.deltaTime, 0.05f);
            world.focus = car.pos;

            if (spawning && world.IsReadyAt(spawnAt.x, spawnAt.y))
            {
                var r = world.NearestRoad(spawnAt.x, spawnAt.y, 400f, 0f);
                if (r.found || Time.time - spawnSince > 6f)
                {
                    if (r.found) car.Place(r.point, r.y > 1f ? r.y : 0f, r.yaw);
                    spawning = false;
                    car.frozen = mode != Mode.Drive;
                    rig.Snap();
                    var cb = onSpawned; onSpawned = null;
                    cb?.Invoke();
                }
            }

            bool driving = mode == Mode.Drive && !paused;
            var c = driving ? Controls.Read() : new ControlState();
            if (driving) car.Step(dt, c, world);
            engine.Set(sound && driving && !car.frozen, Mathf.Abs(car.vF) / car.spec.max, c.throttle);

            ground.position = new Vector3(Mathf.Round(car.pos.x / 64f) * 64f, 0f, Mathf.Round(car.pos.y / 64f) * 64f);
            sky.position = cam.transform.position;
            if (Application.platform == RuntimePlatform.Android && Input.GetKeyDown(KeyCode.Escape))
            {
                if (mode == Mode.Drive) SetPaused(!paused); else Application.Quit();
            }
            if (Input.GetKeyDown(KeyCode.C) && driving) rig.Cycle();
            if (Input.GetKeyDown(KeyCode.R) && driving) Respawn();
        }

        void OnApplicationPause(bool p) { if (p && mode == Mode.Drive && !paused) SetPaused(true); }

        // ---------------- settings ----------------
        public void SetVehicle(bool isAuto)
        {
            auto = isAuto; PlayerPrefs.SetInt("auto", auto ? 1 : 0);
            car.SetModel(auto); engine.SetVoice(auto);
            ApplyTime();
        }
        public void SetTilt(bool t) { Controls.tilt = t; PlayerPrefs.SetInt("tilt", t ? 1 : 0); }
        public void SetSound(bool s) { sound = s; PlayerPrefs.SetInt("sound", s ? 1 : 0); }
        public void SetTime(int t) { timeOfDay = t; PlayerPrefs.SetInt("time", t); ApplyTime(); }
        public void SetQuality(int q) { quality = q; PlayerPrefs.SetInt("quality", q); ApplyQuality(); }

        void ApplyQuality()
        {
            float fogEnd;
            QualitySettings.vSyncCount = 0;
            QualitySettings.shadowCascades = 1;
            QualitySettings.shadowProjection = ShadowProjection.CloseFit;
            switch (quality)
            {
                case 0:
                    world.radius = 1; fogEnd = 650f; Application.targetFrameRate = 30;
                    QualitySettings.shadows = ShadowQuality.Disable; QualitySettings.antiAliasing = 0; QualitySettings.pixelLightCount = 1;
                    break;
                case 1:
                    world.radius = 1; fogEnd = 950f; Application.targetFrameRate = 60;
                    QualitySettings.shadows = ShadowQuality.HardOnly; QualitySettings.shadowResolution = ShadowResolution.Medium; QualitySettings.shadowDistance = 70f;
                    QualitySettings.antiAliasing = 2; QualitySettings.pixelLightCount = 2;
                    break;
                default:
                    world.radius = 2; fogEnd = 1700f; Application.targetFrameRate = 60;
                    QualitySettings.shadows = ShadowQuality.All; QualitySettings.shadowResolution = ShadowResolution.High; QualitySettings.shadowDistance = 140f;
                    QualitySettings.antiAliasing = 4; QualitySettings.pixelLightCount = 2;
                    break;
            }
            sun.shadows = quality == 0 ? LightShadows.None : quality == 1 ? LightShadows.Hard : LightShadows.Soft;
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Linear;
            RenderSettings.fogStartDistance = fogEnd * 0.25f;
            RenderSettings.fogEndDistance = fogEnd;
            cam.farClipPlane = fogEnd + 150f;
            sky.localScale = Vector3.one * cam.farClipPlane * 1.8f;
        }

        void ApplyTime()
        {
            Color top, bot, fog, sunC, amSky, amEq, amGnd;
            float sunI, win, hl;
            Vector3 rot;
            switch (timeOfDay)
            {
                case 1:
                    top = new Color(0.29f, 0.37f, 0.6f); bot = new Color(0.95f, 0.66f, 0.45f); fog = new Color(0.85f, 0.64f, 0.52f);
                    sunC = new Color(1f, 0.66f, 0.38f); sunI = 0.95f; rot = new Vector3(12f, 250f, 0f);
                    amSky = new Color(0.45f, 0.42f, 0.52f); amEq = new Color(0.55f, 0.42f, 0.35f); amGnd = new Color(0.25f, 0.2f, 0.18f);
                    win = 0.55f; hl = 1.5f; break;
                case 2:
                    top = new Color(0.02f, 0.035f, 0.075f); bot = new Color(0.1f, 0.14f, 0.25f); fog = new Color(0.08f, 0.1f, 0.18f);
                    sunC = new Color(0.62f, 0.7f, 1f); sunI = 0.25f; rot = new Vector3(60f, 30f, 0f);
                    amSky = new Color(0.12f, 0.14f, 0.22f); amEq = new Color(0.1f, 0.1f, 0.14f); amGnd = new Color(0.05f, 0.05f, 0.06f);
                    win = 1.1f; hl = 3f; break;
                default:
                    top = new Color(0.37f, 0.62f, 0.85f); bot = new Color(0.79f, 0.87f, 0.94f); fog = new Color(0.75f, 0.84f, 0.92f);
                    sunC = new Color(1f, 0.95f, 0.84f); sunI = 1.15f; rot = new Vector3(50f, -30f, 0f);
                    amSky = new Color(0.62f, 0.68f, 0.78f); amEq = new Color(0.55f, 0.55f, 0.52f); amGnd = new Color(0.42f, 0.37f, 0.3f);
                    win = 0f; hl = 0f; break;
            }
            WorldMaterials.Sky.SetColor("_Top", top);
            WorldMaterials.Sky.SetColor("_Bottom", bot);
            cam.backgroundColor = bot;
            RenderSettings.fogColor = fog;
            RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = amSky; RenderSettings.ambientEquatorColor = amEq; RenderSettings.ambientGroundColor = amGnd;
            sun.color = sunC; sun.intensity = sunI; sun.transform.rotation = Quaternion.Euler(rot);
            WorldMaterials.Walls.SetFloat("_Emission", win);
            if (car.headlight != null) car.headlight.intensity = hl;
        }
    }
}
