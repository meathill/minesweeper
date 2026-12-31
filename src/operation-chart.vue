<template>
  <div class="w-full max-w-4xl flex flex-col gap-3">
    <div class="flex items-center justify-between gap-2">
      <h3 class="text-sm font-semibold">{{ t('chart.title') }}</h3>
      <button class="btn btn-outline btn-xs" @click="emit('download')">{{ t('chart.download') }}</button>
    </div>
    <div class="h-96">
      <Line :options="chartOptions" :data="chartData" />
    </div>

    <!-- 时间窗口滑块：缩放到分钟级精细查看 -->
    <time-range-slider v-if="totalSeconds > 30" v-model="windowSec" :min="0" :max="Math.ceil(totalSeconds)" />

    <!-- SVG 图例：2 区域 + 2 折线分工 -->
    <chart-legend />

    <!-- 备用列表：点不动时可直接点列表回溯 -->
    <div v-if="lowScoreOps.length" class="rounded-lg border border-base-300 bg-base-100 p-3">
      <div class="text-xs font-semibold text-slate-600 mb-2">{{ t('chart.lowScoreList') }}</div>
      <div class="flex flex-wrap gap-1.5">
        <button v-for="op in lowScoreOps" :key="op.clickTimestamp"
          class="btn btn-xs"
          :class="operationStore.selectedTimestamp===op.clickTimestamp ? 'btn-warning' : 'btn-outline'"
          @click="replayTo(op.clickTimestamp, op.index)">
          #{{ op.index }} ({{ op.row }},{{ op.col }}) {{ op.score10 }}/10 · {{ (op.prob*100).toFixed(0) }}%
          <span class="opacity-60">{{ formatTimeLabel(op.timeSinceStartSec) }}</span>
        </button>
      </div>
      <div class="text-[11px] text-slate-400 mt-1">{{ t('chart.lowScoreHint') }}</div>
    </div>

    <div v-if="selectedDetail" class="flex flex-wrap items-center gap-2 text-sm bg-warning/10 border border-warning/30 rounded px-3 py-2">
      <span class="font-semibold">⏪ {{ t('chart.replayed') }}</span>
      <span class="badge badge-sm" :class="selectedDetail.action==='flag'?'badge-error':'badge-info'">{{ selectedDetail.action }}</span>
      <span>{{ t('chart.cell') }} ({{ selectedDetail.row }}, {{ selectedDetail.col }}) #{{ selectedDetail.index }}</span>
      <span class="opacity-60">·</span>
      <span>{{ t('chart.efficiency') }} {{ selectedDetail.score10 }}/10</span>
      <span class="opacity-60">·</span>
      <span>{{ t('chart.mineProb') }} {{ (selectedDetail.prob*100).toFixed(1) }}%</span>
      <span class="opacity-60">·</span>
      <span>{{ formatTimeLabel(selectedDetail.timeSinceStartSec) }}</span>
      <button class="btn btn-xs btn-ghost ml-auto" @click="backToFinal">{{ t('chart.backToFinal') }}</button>
    </div>
    <div v-else class="text-xs opacity-60 text-center">{{ t('chart.clickHint') }}</div>
  </div>
</template>

<script setup>
import {
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Title,
  Tooltip,
} from 'chart.js';
import { computed, onMounted, ref } from 'vue';
import { Line } from 'vue-chartjs';
import { useI18n } from 'vue-i18n';
import {
  buildChartDatasets,
  buildChartOptions,
  computeTickStep,
} from './chart-config.ts';
import { formatTimeLabel, transferEventsToData } from './chart-data.js';
import ChartLegend from './chart-legend.vue';
import { useOperationRecordsStore } from './store/operationRecords.js';
import TimeRangeSlider from './time-range-slider.vue';

const { t } = useI18n();

ChartJS.register(
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
);

const emit = defineEmits(['replay', 'download']);

const operationStore = useOperationRecordsStore();
const operationEvents = operationStore.operationRecords.operationEvents;

const totalSeconds = ref(0);
const isMinuteScale = ref(false);
const windowSec = ref([0, 0]);
const operationEventsData = ref([]);
const efficiencyPerOp = ref([]);
const mineProbPerOp = ref([]);
const flagPerOp = ref([]);
const openPerOp = ref([]);

const lowScoreOps = computed(() =>
  [...operationStore.efficiencyEvents]
    .filter((e) => e.score10 < 9)
    .sort(
      (a, b) =>
        a.score10 - b.score10 || a.timeSinceStartSec - b.timeSinceStartSec,
    )
    .slice(0, 8),
);

const selectedDetail = computed(() => {
  const idx = operationStore.selectedIndex;
  if (idx == null) return null;
  const ts = operationStore.selectedTimestamp;
  const ev =
    operationStore.efficiencyEvents.find(
      (e) => e.index === idx && (ts == null || e.clickTimestamp === ts),
    ) || operationStore.efficiencyEvents.find((e) => e.index === idx);
  if (!ev) {
    const op = operationEvents.find((e) => e.index === idx);
    if (!op) return null;
    return {
      index: idx,
      row: op.row ?? '?',
      col: op.col ?? '?',
      action: op.type,
      score10: '-',
      prob: 0,
      timeSinceStartSec: op.timeSinceStartSec ?? 0,
    };
  }
  return ev;
});

function scrollToStage() {
  const stage = document.getElementById('stage');
  if (stage) stage.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function replayTo(timestamp, cellIndex = null) {
  const snap = operationStore.findSnapshotAt(timestamp);
  if (!snap) return;
  if (cellIndex != null) operationStore.selectOperation(cellIndex, timestamp);
  else operationStore.clearSelection();
  emit('replay', snap);
  scrollToStage();
}

function backToFinal() {
  operationStore.clearSelection();
  const final = operationStore.findFinalSnapshot();
  if (final) emit('replay', final);
  scrollToStage();
}

const xMin = computed(() =>
  isMinuteScale.value ? windowSec.value[0] / 60 : windowSec.value[0],
);
const xMax = computed(() =>
  isMinuteScale.value ? windowSec.value[1] / 60 : windowSec.value[1],
);
const tickStep = computed(() =>
  computeTickStep(windowSec.value, isMinuteScale.value),
);

const chartData = computed(() => ({
  datasets: buildChartDatasets({
    t,
    buckets: operationEventsData.value,
    openPoints: openPerOp.value,
    flagPoints: flagPerOp.value,
    efficiencyPoints: efficiencyPerOp.value,
    mineProbPoints: mineProbPerOp.value,
    selectedIndex: operationStore.selectedIndex,
    selectedTimestamp: operationStore.selectedTimestamp,
  }),
}));

const chartOptions = computed(() =>
  buildChartOptions({
    t,
    isMinuteScale: isMinuteScale.value,
    xMin: xMin.value,
    xMax: xMax.value,
    tickStep: tickStep.value,
    getPointAt: (datasetIndex, index) =>
      chartData.value.datasets[datasetIndex]?.data?.[index],
    onSelectPoint: replayTo,
    onResetToFinal: backToFinal,
  }),
);

onMounted(() => {
  const {
    buckets,
    effPoints,
    probPoints,
    flagPoints,
    openPoints,
    totalSeconds: total,
    isMinuteScale: minuteScale,
  } = transferEventsToData({
    events: operationEvents,
    efficiencyEvents: operationStore.efficiencyEvents,
    startTimeStamp: operationStore.operationRecords.startTimeStamp,
  });
  operationEventsData.value = buckets;
  efficiencyPerOp.value = effPoints;
  mineProbPerOp.value = probPoints;
  flagPerOp.value = flagPoints;
  openPerOp.value = openPoints;
  totalSeconds.value = Math.ceil(total);
  isMinuteScale.value = minuteScale;
  windowSec.value = [0, Math.ceil(total)];
});
</script>

<script>
export default {
  name: 'OperationChart',
};
</script>
