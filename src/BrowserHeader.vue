<script setup lang="ts">
import { onBeforeUnmount, shallowRef } from 'vue';
import { ButtonComponent } from '@syncfusion/ej2-vue-buttons';
import { DropDownButtonComponent } from '@syncfusion/ej2-vue-splitbuttons';
import type { MenuEventArgs } from '@syncfusion/ej2-splitbuttons';
import { openAiSettings } from './browser/components/ai-settings';
import { logoRects, markTheme, providerState, themeContent, themeItems } from './browser/components/header-model';
import { onConnectionChange } from './browser/sdk/model-mode';
import { setTheme, type ThemeChoice } from './browser/theme';

const themeMarkup = themeContent();
const provider = shallowRef(providerState());
onBeforeUnmount(onConnectionChange(() => { provider.value = providerState(); }));

function selectTheme({ item }: MenuEventArgs) {
  if (item.id) setTheme(item.id as ThemeChoice);
}
</script>

<template>
  <header class="app-header">
    <a class="app-header__brand" href="#/" aria-label="Syncfusion AI SDK Vue Samples, home">
      <svg viewBox="0 0 320 320" class="app-logo" aria-hidden="true">
        <rect v-for="([x,y], index) in logoRects" :key="index" :x="x" :y="y" width="70" height="70" class="app-logo__navy" />
        <rect x="186" y="143" width="70" height="70" class="app-logo__orange" />
        <polygon points="248,20 303,67 256,121 202,74" class="app-logo__orange" />
      </svg>
      <span class="app-header__product">AI SDK Vue Samples</span>
    </a>
    <DropDownButtonComponent type="button" aria-label="Theme" title="Theme" :content="themeMarkup"
      css-class="app-header__button app-theme-menu" :items="themeItems" :enable-html-sanitizer="false"
      :before-item-render="markTheme" :select="selectTheme" />
    <span v-if="provider.online" :class="['app-header__chip', { 'is-live': provider.connected }]" role="status" v-html="provider.content"></span>
    <ButtonComponent v-else type="button" :aria-label="provider.label" :title="provider.title" :disabled="provider.disabled"
      :css-class="'e-primary app-header__provider' + (provider.connected ? ' is-connected' : '')"
      :content="provider.content" :enable-html-sanitizer="false" @click="openAiSettings()" />
  </header>
</template>
