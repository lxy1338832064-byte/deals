<script setup>
import { computed } from 'vue';
import { goneNote, num, priceParts } from '../lib/format.js';
import CardActions from './CardActions.vue';
import CardPicture from './CardPicture.vue';
const props = defineProps({
  deal: { type: Object, required: true }, index: { type: Number, default: 0 },
  onPick: { type: Function, default: null }, onHide: { type: Function, default: null },
});
const now = computed(() => priceParts(props.deal.price));
const cut = computed(() => props.deal.launchPrice > props.deal.price && !props.deal.gone);
const percent = computed(() => Math.round(props.deal.rate * 100));
const zhe = computed(() => (props.deal.price / props.deal.launchPrice * 10).toFixed(1));
</script>

<template>
  <article class="card deal-card" role="listitem" :data-id="props.deal.id">
    <div class="deal-card__visual">
      <CardPicture :image="props.deal.image" :url="props.deal.url" :name="props.deal.name" />
      <span v-if="cut" class="deal-card__badge"><strong>{{ zhe }}</strong> 折</span>
      <CardActions :watched="props.deal.tracked" :on-pick="props.onPick" :on-hide="props.onHide" />
    </div>
    <div class="deal-card__body">
      <a class="card__name" :href="props.deal.url" target="_blank" rel="noreferrer" :title="props.deal.name">{{ props.deal.name }}</a>
      <div class="deal-card__pricing">
        <span class="deal-card__price" :aria-label="`现价 ${props.deal.price} 元`"><span>{{ now.sym }}</span>{{ now.int }}<small>{{ now.dec }}</small></span>
        <del v-if="cut" class="deal-card__original" :aria-label="`记录原价 ${props.deal.launchPrice} 元`" :title="`已记录的最高原价：¥${props.deal.launchPrice}`">¥{{ num(props.deal.launchPrice) }}</del>
      </div>
      <div v-if="cut" class="deal-card__discount"><span>直降 <b>{{ percent }}%</b></span><span>省 <b>¥{{ num(Math.round(props.deal.saving)) }}</b></span></div>
      <p v-else class="deal-card__status">{{ props.deal.gone ? goneNote(props.deal.lastSeenAt) : '持续关注价格变化' }}</p>
    </div>
  </article>
</template>
