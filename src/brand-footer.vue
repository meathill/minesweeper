<script setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { brandNetwork, getBrandFooterCopy } from './brand-network.js';

const { locale, t } = useI18n();

const copy = computed(() => getBrandFooterCopy(locale.value));
</script>

<template>
  <footer class="brand-footer">
    <div class="brand-footer-inner">
      <div>
        <a class="brand-footer-name" :href="brandNetwork.organization.url">Meathill Studio</a>
        <p>© {{ new Date().getFullYear() }} {{ brandNetwork.organization.legalName }}. {{ t('footer.rights') }}</p>
        <p class="mt-2 text-xs">
          <a href="https://meathill.com" target="_blank" rel="noopener">meathill.com</a>
          <template v-for="link in copy.legalLinks" :key="link.href">
            · <a :href="link.href" target="_blank" rel="noopener">{{ link.label }}</a>
          </template>
        </p>
      </div>
      <nav :aria-label="copy.nav" class="brand-footer-links">
        <a v-for="site in brandNetwork.footerLinks" :href="site.url" :key="site.id">{{ site.name }}</a>
        <a :href="brandNetwork.allProductsUrl">{{ copy.all }}</a>
      </nav>
    </div>
  </footer>
</template>
