using UnityEngine;

namespace Hyd3D
{
    // Synthesised engine loop (no audio assets): pitch follows speed, volume follows throttle.
    public class EngineAudio : MonoBehaviour
    {
        AudioSource src;
        bool autoSound;

        void Awake()
        {
            src = gameObject.AddComponent<AudioSource>();
            src.loop = true; src.playOnAwake = false; src.spatialBlend = 0f; src.volume = 0f;
            SetVoice(false);
        }

        public void SetVoice(bool auto)
        {
            autoSound = auto;
            bool was = src.isPlaying;
            src.Stop();
            src.clip = Make(auto ? 38 : 52, auto);
            if (was) src.Play();
        }

        static AudioClip Make(int baseHz, bool auto)
        {
            const int rate = 22050;
            int n = rate; // 1 s loop; integer-Hz partials loop seamlessly
            var d = new float[n];
            var rnd = new System.Random(1);
            float lp = 0f;
            for (int i = 0; i < n; i++)
            {
                float t = (float)i / rate;
                float s = 0.5f * Mathf.Sin(2 * Mathf.PI * baseHz * t)
                        + 0.3f * Mathf.Sin(2 * Mathf.PI * baseHz * 2 * t)
                        + 0.18f * Mathf.Sin(2 * Mathf.PI * baseHz * 3 * t)
                        + (auto ? 0.25f * Mathf.Sign(Mathf.Sin(2 * Mathf.PI * baseHz * 0.5f * t)) : 0f);
                lp += ((float)rnd.NextDouble() * 2f - 1f - lp) * 0.08f;
                d[i] = (s * 0.55f + lp * 0.5f) * 0.5f;
            }
            var clip = AudioClip.Create(auto ? "auto" : "engine", n, 1, rate, false);
            clip.SetData(d, 0);
            return clip;
        }

        public void Set(bool on, float speedFrac, float throttle)
        {
            if (on && !src.isPlaying) src.Play();
            if (!on && src.isPlaying) src.Pause();
            src.pitch = Mathf.Lerp(src.pitch, (autoSound ? 0.8f : 0.7f) + speedFrac * 1.5f + throttle * 0.15f, 0.15f);
            src.volume = Mathf.Lerp(src.volume, on ? 0.16f + throttle * 0.12f : 0f, 0.2f);
        }
    }
}
