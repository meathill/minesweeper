<script setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { brandNetwork, getBrandSwitcherCopy } from './brand-network.js';
import CossDropdown from './coss-dropdown.vue';

const { locale } = useI18n();

const labels = computed(() => getBrandSwitcherCopy(locale.value));
</script>

<template>
  <CossDropdown :label="labels.network" panel-class="coss-dropdown-wide">
    <a
      v-for="site in brandNetwork.sites"
      :key="site.id"
      class="coss-dropdown-item"
      :aria-current="site.id === 'minesweeper' ? 'page' : undefined"
      :href="site.url"
    >
      <span>{{ site.name }}</span>
      <small v-if="site.id === 'minesweeper'" class="coss-dropdown-badge">{{ labels.current }}</small>
    </a>
    <hr class="coss-dropdown-separator" />
    <a class="coss-dropdown-item coss-dropdown-directory" :href="brandNetwork.allProductsUrl">
      <span>{{ labels.all }}</span>
      <span aria-hidden="true">→</span>
    </a>
  </CossDropdown>
</template>
