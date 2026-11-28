// Vertex-coloured Blinn-Phong surface shader for the city (built-in render pipeline).
// _UseVC = 1 multiplies by mesh vertex colours (baked into tiles); 0 ignores them (primitives).
Shader "Hyd/Lit"
{
    Properties
    {
        _Color ("Color", Color) = (1,1,1,1)
        _MainTex ("Texture", 2D) = "white" {}
        _EmissionMap ("Emission map", 2D) = "black" {}
        _Emission ("Emission strength", Float) = 0
        _UseVC ("Use vertex colour", Float) = 1
        _Gloss ("Gloss", Range(0,1)) = 0
        _SpecColor ("Specular colour", Color) = (0.5,0.5,0.5,1)
        _OffsetF ("Depth offset factor", Float) = 0
        _OffsetU ("Depth offset units", Float) = 0
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" }
        LOD 200
        Offset [_OffsetF], [_OffsetU]

        CGPROGRAM
        #pragma surface surf BlinnPhong fullforwardshadows
        #pragma target 3.0

        sampler2D _MainTex;
        sampler2D _EmissionMap;
        fixed4 _Color;
        half _Emission;
        half _UseVC;
        half _Gloss;

        struct Input
        {
            float2 uv_MainTex;
            float4 color : COLOR;
        };

        void surf (Input IN, inout SurfaceOutput o)
        {
            fixed4 vc = lerp(fixed4(1,1,1,1), IN.color, _UseVC);
            fixed4 c = tex2D(_MainTex, IN.uv_MainTex) * vc * _Color;
            o.Albedo = c.rgb;
            o.Emission = tex2D(_EmissionMap, IN.uv_MainTex).rgb * _Emission;
            o.Specular = 0.5;
            o.Gloss = _Gloss;
            o.Alpha = 1;
        }
        ENDCG
    }
    FallBack "Diffuse"
}
