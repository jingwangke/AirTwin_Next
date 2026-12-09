import { defineComponent } from 'vue';
import loginHeroUrl from '../assets/login-hero-uav.jpg';

export const LoginArtwork = defineComponent({
    setup() {
        return () => <section class="login-art" aria-labelledby="login-art-title">
            <img class="login-hero-img" src={loginHeroUrl} alt="" aria-hidden="true" fetchpriority="high"/>
            <div class="login-art-heading">
                <span class="login-art-eyebrow" lang="en">LOW-ALTITUDE RF DIGITAL TWIN</span>
                <h2 id="login-art-title">低空电磁数字孪生</h2>
                <p>三维城市场景建模 · 无线覆盖仿真 · 多无人机协同航迹规划</p>
            </div>
            <dl class="login-telemetry" aria-label="仿真能力">
                <div><dt>空域分层</dt><dd>20–120 m</dd></div>
                <div><dt>电磁场强</dt><dd>SINR · RSRP</dd></div>
                <div><dt>多机协同</dt><dd>3D 航迹规划</dd></div>
            </dl>
        </section>;
    },
});
