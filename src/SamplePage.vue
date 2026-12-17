<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { ComponentPublicInstance } from 'vue';
import { ButtonComponent } from '@syncfusion/ej2-vue-buttons';
import { TabComponent } from '@syncfusion/ej2-vue-navigations';
import type { SelectEventArgs } from '@syncfusion/ej2-navigations';
import BrowserIcon from './BrowserIcon.vue';
import { openAiSettings } from './browser/components/ai-settings';
import { mountSample, type SampleSession } from './browser/components/sample-session';
import { labelFor, panelId, tabsFor, type SampleRoute } from './browser/navigation';
import { TABS, writeRoute, type SampleTab } from './browser/router';
import { getConnection, isConnectionChecked, isProxyReachable, ONLINE_DEMO, onConnectionChange } from './browser/sdk/model-mode';

const props = defineProps<{ route: SampleRoute }>();
const classes: Record<SampleTab, string> = {
  app: 'sample-page__panel sample-page__panel--app',
  demo: 'sample-page__content',
  code: 'sample-page__panel',
  api: 'sample-page__panel',
  options: 'sample-page__panel sample-page__panel--padded',
  timeline: 'sample-page__panel sample-page__panel--padded'
};
const animation = { previous: { effect: 'None' as const }, next: { effect: 'None' as const } };
const desktopQuery = window.matchMedia('(min-width: 901px)');
const desktop = ref(desktopQuery.matches);
const connection = shallowRef(getConnection());
// Bumped on every connection change: the notice reads plain module state (proxy reachable, check done), which Vue cannot track.
const connectionVersion = ref(0);
const overlayOpen = ref(false);
const tabs = computed(() => tabsFor(props.route.sample));
const items = computed(() => tabs.value.map((tab) => ({
  header: { text: labelFor(props.route.sample, tab) }, content: '', cssClass: tab === 'options' ? 'sample-tab--options' : ''
})));
// On desktop the Settings route opens the overlay on top of the tab already showing.
let lastTab: SampleTab = 'demo';
let currentSub = '';
const active = computed<SampleTab>(() => {
  const { tab } = props.route;
  const requested = tabs.value.includes(tab) ? tab : 'demo';
  if (!(tab === 'options' && desktop.value) && tabs.value.includes(tab)) lastTab = tab;
  return requested === 'options' && desktop.value ? lastTab : requested;
});
const notice = computed(() => {
  void connectionVersion.value;
  const reachable = isProxyReachable();
  return {
    reachable,
    shown: isConnectionChecked() && !connection.value.connected,
    text: reachable
      ? 'Connect an AI provider to run this sample.'
      : ONLINE_DEMO
        ? 'The AI demo service is not reachable right now. Please try again in a moment.'
        : 'The AI proxy is not reachable. Start the sample with npm start, or with node server.mjs from the release folder, instead of opening the HTML file directly.'
  };
});
const panels = {} as Record<SampleTab, HTMLDivElement>;
const sidebar = ref<HTMLDivElement>();
const overlay = ref<HTMLDivElement>();
const optionsButton = ref<HTMLButtonElement>();
let session: SampleSession | undefined;
let removed = false;

function setPanel(tab: SampleTab, el: Element | ComponentPublicInstance | null) {
  if (el instanceof HTMLDivElement) panels[tab] = el;
}

function select(event: SelectEventArgs) {
  if (!event.isInteracted) return;
  const next = tabs.value[event.selectedIndex ?? 0];
  if (next !== props.route.tab) writeRoute(props.route.sample.id, next, next === 'demo' ? currentSub : '');
}

function place() {
  if (!session) return;
  const target = desktop.value ? overlay.value! : panels.options;
  target.append(session.optionsElement);
  if (!desktop.value) overlayOpen.value = false;
  else if (props.route.tab === 'options') writeRoute(props.route.sample.id, 'demo', currentSub);
}

function show() {
  if (props.route.tab === 'demo') currentSub = props.route.sub;
  session?.show(active.value, props.route.sub);
}

function onDesktopChange() { desktop.value = desktopQuery.matches; }
function onOutside(event: Event) {
  const target = event.target;
  // A dropdown list inside the form opens its list in a popup attached to the page body; that is not an outside click.
  if (!overlayOpen.value || !(target instanceof Element)) return;
  if (overlay.value?.contains(target) || optionsButton.value?.contains(target) || target.closest('.e-popup, .e-dialog')) return;
  overlayOpen.value = false;
}
function onKey(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !overlayOpen.value) return;
  overlayOpen.value = false;
  optionsButton.value?.focus();
}

function onApplied() {
  overlayOpen.value = false;
  optionsButton.value?.focus();
}

let stopConnection: (() => void) | undefined;
onMounted(() => {
  if (props.route.tab === 'demo') currentSub = props.route.sub;
  const sync = () => { connection.value = { ...getConnection() }; connectionVersion.value++; };
  stopConnection = onConnectionChange(sync);
  sync(); // the first check may have finished before this page mounted
  desktopQuery.addEventListener('change', onDesktopChange);
  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKey);
  document.addEventListener('sample-options-applied', onApplied);
  overlayOpen.value = props.route.tab === 'options' && desktop.value;
  queueMicrotask(() => {
    if (removed) return;
    session = mountSample(props.route.sample, panels, sidebar.value!);
    place();
    show();
  });
});
onBeforeUnmount(() => {
  removed = true;
  stopConnection?.();
  desktopQuery.removeEventListener('change', onDesktopChange);
  document.removeEventListener('pointerdown', onOutside, true);
  document.removeEventListener('keydown', onKey);
  document.removeEventListener('sample-options-applied', onApplied);
  const mounted = session;
  if (mounted) queueMicrotask(() => mounted.destroy());
});
watch(desktop, place, { flush: 'post' });
watch(() => props.route, show, { flush: 'post' });
watch([() => props.route.tab, desktop], () => { overlayOpen.value = props.route.tab === 'options' && desktop.value; });
</script>

<template>
  <section class="sample-page" :data-sample="route.sample.id">
    <header class="sample-page__header">
      <div class="sample-page__title-row"><h1 class="sample-page__title">{{ route.sample.title }}</h1></div>
      <p class="sample-page__description">{{ route.sample.description }}</p>
      <div class="sample-page__toolbar">
        <div ref="sidebar" style="display: contents"></div>
        <TabComponent :aria-label="route.sample.title + ' views'" :items="items" :selected-item="tabs.indexOf(active)"
          header-placement="Top" :animation="animation" css-class="sample-tabs" :selected="select" />
        <button ref="optionsButton" class="sample-options-btn" type="button" aria-haspopup="dialog"
          :aria-expanded="overlayOpen" @click="overlayOpen = !overlayOpen">
          <BrowserIcon name="settings" :size="18" />Settings<BrowserIcon name="expand_more" :size="16" />
        </button>
        <div ref="overlay" class="sample-options-overlay" role="dialog" aria-label="Settings" :hidden="!overlayOpen">
          <h2 class="sample-options-overlay__title">Settings</h2>
        </div>
      </div>
    </header>
    <div class="sample-connect" role="status" :hidden="!notice.shown">
      <span class="sample-connect__text">{{ notice.text }}</span>
      <ButtonComponent type="button" css-class="e-primary e-small" content="Connect AI provider"
        :style="notice.reachable ? undefined : { display: 'none' }" @click="openAiSettings()" />
    </div>
    <div v-for="tab in TABS" :key="tab" :ref="(el) => setPanel(tab, el)" :id="panelId(route.sample, tab)"
      :class="classes[tab]" :hidden="active !== tab" role="tabpanel" :aria-label="labelFor(route.sample, tab)"></div>
  </section>
</template>
