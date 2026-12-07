<script setup>
import { onMounted, ref } from 'vue';
import { api } from '../lib/account.js';
const users=ref([]), invitations=ref([]), selected=ref(null), favorites=ref([]), username=ref(''), invitation=ref(null), busy=ref(false), error=ref(''), message=ref('');
const date=(value)=>new Date(value).toLocaleDateString('zh-CN');
async function load(){const [u,i]=await Promise.all([api('admin/users'),api('admin/invites')]);users.value=u.users;invitations.value=i.invitations;}
async function create(){busy.value=true;error.value='';message.value='';try{invitation.value=await api('admin/invites','POST',{username:username.value});username.value='';await load();}catch(e){error.value=e.message;}finally{busy.value=false;}}
async function view(user){busy.value=true;error.value='';try{const result=await api('admin/favorites?userId='+encodeURIComponent(user.id));selected.value=result.user;favorites.value=result.favorites;}catch(e){error.value=e.message;}finally{busy.value=false;}}
async function revoke(item){error.value='';try{await api('admin/invites/revoke','POST',{id:item.id});if(invitation.value?.username===item.username)invitation.value=null;await load();}catch(e){error.value=e.message;}}
async function copy(){try{await navigator.clipboard.writeText(invitation.value.url);message.value='邀请链接已复制，请自行发给对应人员。';}catch{message.value='请选中下方链接手动复制。';}}
onMounted(async()=>{try{await load();}catch(e){error.value=e.message;}});
</script>
<template>
  <section class="admin-panel" aria-label="超级管理员管理">
    <h3>人员与邀请管理</h3><p>受邀人员自行设置密码。邀请七天内有效，仅能使用一次；同名重新邀请会作废旧链接。</p>
    <form class="admin-invite" @submit.prevent="create"><label>为受邀人员设置用户名<input v-model="username" required minlength="3" maxlength="32" pattern="[a-zA-Z0-9_-]{3,32}" placeholder="例如：xiaoming" autocomplete="off" /></label><button type="submit" :disabled="busy">生成邀请链接</button></form>
    <div v-if="invitation" class="admin-link"><label>专属邀请链接（仅本次生成后显示）<input :value="invitation.url" readonly @focus="$event.target.select()" /></label><button type="button" @click="copy">复制链接</button><p>{{ invitation.username }} · {{ date(invitation.expiresAt) }} 前有效</p></div>
    <p v-if="message" role="status">{{ message }}</p><p v-if="error" class="account-error" role="alert">{{ error }}</p>
    <h4>已注册人员</h4><p v-if="!users.length">暂无已注册人员。</p><ul class="admin-list"><li v-for="user in users" :key="user.id"><div><strong>{{ user.username }}</strong><small>{{ user.isAdmin ? '超级管理员' : '普通用户' }} · {{ user.favorite_count }} 件收藏</small></div><button type="button" :disabled="busy" @click="view(user)">查看收藏</button></li></ul>
    <section v-if="selected" class="admin-favorites"><div class="admin-section-title"><h4>{{ selected.username }} 的收藏（{{ favorites.length }}）</h4><button type="button" @click="selected=null">关闭查看</button></div><p v-if="!favorites.length">该用户暂无收藏。</p><ul class="admin-list"><li v-for="favorite in favorites" :key="favorite.id"><img :src="favorite.image" :alt="favorite.name" loading="lazy" /><a :href="favorite.url" target="_blank" rel="noreferrer">{{ favorite.name }}<strong>¥{{ favorite.price }}</strong></a></li></ul></section>
    <h4>邀请记录</h4><ul class="admin-list"><li v-for="item in invitations" :key="item.id"><div><strong>{{ item.username }}</strong><small>{{ item.used_at ? '已注册' : item.expires_at > Date.now() ? '待注册 · '+date(item.expires_at)+' 前有效' : '已失效' }}</small></div><button v-if="!item.used_at && item.expires_at > Date.now()" type="button" @click="revoke(item)">作废邀请</button></li></ul>
  </section>
</template>
