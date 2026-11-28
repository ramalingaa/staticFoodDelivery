using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;

namespace Hyd3D
{
    // A UI element that reports "held" while any finger is on it (multi-touch safe).
    public class HoldButton : MonoBehaviour, IPointerDownHandler, IPointerUpHandler
    {
        readonly HashSet<int> pointers = new HashSet<int>();
        public bool Held => pointers.Count > 0;
        public System.Action<bool> onChange;
        public void OnPointerDown(PointerEventData e) { pointers.Add(e.pointerId); onChange?.Invoke(true); }
        public void OnPointerUp(PointerEventData e) { pointers.Remove(e.pointerId); if (pointers.Count == 0) onChange?.Invoke(false); }
        void OnDisable() { pointers.Clear(); onChange?.Invoke(false); }
    }

    public static class Controls
    {
        public static HoldButton left, right, gas, brake, drift, boost;
        public static bool tilt;           // steer by tilting the phone
        public static float tiltGain = 2.4f;

        public static ControlState Read()
        {
            var c = new ControlState();
            float s = 0f;
            if (left != null && left.Held) s -= 1f;
            if (right != null && right.Held) s += 1f;
            if (Input.GetKey(KeyCode.A) || Input.GetKey(KeyCode.LeftArrow)) s -= 1f;
            if (Input.GetKey(KeyCode.D) || Input.GetKey(KeyCode.RightArrow)) s += 1f;
            if (tilt && SystemInfo.supportsAccelerometer)
            {
                // Landscape: rotating the phone like a steering wheel changes the device-space Y component of gravity.
                float sign = Screen.orientation == ScreenOrientation.LandscapeRight ? 1f : -1f;
                float a = Input.acceleration.y * sign;
                if (Mathf.Abs(a) < 0.04f) a = 0f; // dead zone
                s += Mathf.Clamp(a * tiltGain, -1f, 1f);
            }
            c.steer = Mathf.Clamp(s, -1f, 1f);
            c.throttle = (gas != null && gas.Held) || Input.GetKey(KeyCode.W) || Input.GetKey(KeyCode.UpArrow) ? 1f : 0f;
            c.brake = (brake != null && brake.Held) || Input.GetKey(KeyCode.S) || Input.GetKey(KeyCode.DownArrow) ? 1f : 0f;
            c.handbrake = (drift != null && drift.Held) || Input.GetKey(KeyCode.Space);
            c.boost = (boost != null && boost.Held) || Input.GetKey(KeyCode.LeftShift) || Input.GetKey(KeyCode.RightShift);
            return c;
        }
    }
}
