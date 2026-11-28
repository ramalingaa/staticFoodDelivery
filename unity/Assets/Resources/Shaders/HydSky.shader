// Gradient sky dome drawn on an inside-out sphere that follows the camera.
Shader "Hyd/Sky"
{
    Properties
    {
        _Top ("Top", Color) = (0.37,0.62,0.85,1)
        _Bottom ("Horizon", Color) = (0.79,0.87,0.94,1)
    }
    SubShader
    {
        Tags { "Queue"="Background" "RenderType"="Background" "PreviewType"="Skybox" }
        Cull Front
        ZWrite Off

        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "UnityCG.cginc"

            fixed4 _Top;
            fixed4 _Bottom;

            struct v2f
            {
                float4 pos : SV_POSITION;
                float h : TEXCOORD0;
            };

            v2f vert (appdata_base v)
            {
                v2f o;
                o.pos = UnityObjectToClipPos(v.vertex);
                o.h = normalize(v.vertex.xyz).y;
                return o;
            }

            fixed4 frag (v2f i) : SV_Target
            {
                return lerp(_Bottom, _Top, pow(saturate(i.h), 0.55));
            }
            ENDCG
        }
    }
}
