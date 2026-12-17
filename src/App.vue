<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import BrowserHeader from './BrowserHeader.vue';
import BrowserIcon from './BrowserIcon.vue';
import SamplePage from './SamplePage.vue';
import { resolveRoute } from './browser/navigation';
import { readRoute, routeHash, startRouter } from './browser/router';
import { ONLINE_DEMO } from './browser/sdk/model-mode';

import { samples } from './browser/samples';
import { refreshConnection } from './browser/sdk/model-mode';

const footerNote = ONLINE_DEMO
  ? 'Samples are for demonstration purposes. AI-generated output may be inaccurate. Prompts are sent to a shared demo AI service, with a daily usage limit for each visitor.'
  : 'Samples are for demonstration purposes. AI-generated output may be inaccurate. Prompts are sent to your connected AI provider and may incur provider charges.';
const route = shallowRef(readRoute());
const active = computed(() => resolveRoute(route.value));
const drawer = ref(false);
const switcher = ref<HTMLButtonElement>();
let stop: (() => void) | undefined;

function onKey(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !drawer.value) return;
  drawer.value = false;
  switcher.value?.focus();
}

onMounted(() => {
  void refreshConnection();
  stop = startRouter((next) => { drawer.value = false; route.value = next; });
  document.addEventListener('keydown', onKey);
});
onBeforeUnmount(() => {
  stop?.();
  document.removeEventListener('keydown', onKey);
});
</script>

<template>
  <div class="app">
    <BrowserHeader />
    <main class="app-main" id="app-main">
      <div v-if="active" class="sample-layout">
        <nav class="sample-nav" :class="{ 'is-open': drawer }" id="sample-nav" aria-label="Samples">
          <a class="sample-nav__back" href="#/" @click="drawer = false"><BrowserIcon name="arrow_back" /><span>Home</span></a>
          <ol class="sample-nav__list">
            <li v-for="sample in samples" :key="sample.id">
              <a class="sample-nav__item" :href="routeHash(sample.id)" :aria-current="sample.id === active.sample.id ? 'page' : undefined"
                @click="drawer = false"><BrowserIcon :name="sample.icon" /><span>{{ sample.title }}</span></a>
            </li>
          </ol>
        </nav>
        <div class="sample-nav-backdrop" :class="{ 'is-shown': drawer }" @click="drawer = false"></div>
        <div class="sample-main">
          <button ref="switcher" class="e-btn sample-switch" type="button" title="Switch sample" aria-label="Switch sample"
            aria-controls="sample-nav" :aria-expanded="drawer" @click="drawer = !drawer"><BrowserIcon name="menu" /><span>Switch sample</span></button>
          <SamplePage :key="active.sample.id" :route="active" />
        </div>
      </div>
      <section v-else class="catalog" aria-labelledby="catalog-title">
        <h1 class="catalog__title" id="catalog-title">AI SDK Samples</h1>
        <p class="catalog__intro">Run each interactive sample with your own AI provider, and inspect its TypeScript implementation.</p>
        <ul class="catalog__grid">
          <li v-for="sample in samples" :key="sample.id" class="catalog__item">
            <a class="catalog-card" :href="routeHash(sample.id)">
              <div class="catalog-card__head">
                <span class="catalog-card__icon"><BrowserIcon :name="sample.icon" :size="22" /></span>
                <span class="catalog-card__tag">{{ sample.tag }}</span>
              </div>
              <h2 class="catalog-card__title">{{ sample.title }}</h2>
              <p class="catalog-card__desc">{{ sample.description }}</p>
              <span class="catalog-card__open"><span>Open sample</span><BrowserIcon name="arrow_forward" :size="16" /></span>
            </a>
          </li>
        </ul>
      </section>
    </main>
    <footer class="app-footer">
      <p>{{ footerNote }}</p>
      <p class="app-footer__legal">
        <span>© 2026 Syncfusion, Inc. All Rights Reserved.</span>
        <a href="https://www.syncfusion.com/legal/privacy-policy/" target="_blank" rel="noopener noreferrer">Privacy Policy</a>
        <a href="https://www.syncfusion.com/legal/cookie-policy/" target="_blank" rel="noopener noreferrer">Cookie Policy</a>
      </p>
    </footer>
  </div>
</template>
