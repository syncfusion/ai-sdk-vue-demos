<script setup lang="ts">
import { computed } from 'vue';
import { icon, type IconName } from './browser/components/icons';

const props = withDefaults(defineProps<{ name: IconName; size?: number }>(), { size: 18 });
const markup = computed(() => icon(props.name, props.size).innerHTML);
</script>

<template>
  <span class="ui-icon" aria-hidden="true" v-html="markup"></span>
</template>
