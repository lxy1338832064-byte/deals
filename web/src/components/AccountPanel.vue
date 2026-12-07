<script setup>
import { ref } from 'vue';
import AdminPanel from './AdminPanel.vue';
import { account, login, logout, importLocalFavorites, flush, api } from '../lib/account.js';
const username=ref(''), password=ref(''), currentPassword=ref(''), show=ref(false), notice=ref(''), changing=ref(false), adminOpen=ref(false), visibilityAccepted=ref(false);
const invite=ref(new URLSearchParams(location.hash.slice(1)).get('invite')||'');
async function submit() {
  notice.value='';
  if(invite.value && !visibilityAccepted.value){account.error='请先确认超级管理员可查看收藏的说明';return;}
  try { await login(username.value,password.value,invite.value); password.value=''; if(invite.value){invite.value='';history.replaceState(null,'',location.pathname+location.search);} }
  catch { /* account.error is displayed inline */ }
}
async function exit() { try {await logout();} catch(error){notice.value=error.message;} }
async function importFavorites() { try {await importLocalFavorites();notice.value=account.pending?'尚有收藏等待同步':'本机收藏已导入';} catch(error){notice.value=error.message;} }
async function changePassword() {
  try {await api('password','POST',{currentPassword:currentPassword.value,password:password.value});password.value='';currentPassword.value='';changing.value=false;notice.value='密码已更新，其他设备需要重新登录。';} catch(error){notice.value=error.message;}
}
</script>
<template>
  <section class="account-panel" aria-label="账号与收藏同步">
    <template v-if="account.user">
      <div class="account-panel__heading"><div><h2>{{ account.user.username }} <small v-if="account.user.isAdmin" class="admin-badge">超级管理员</small></h2><p>{{ account.syncing ? '正在同步收藏…' : account.pending ? `${account.pending} 项操作待同步` : '云端收藏已连接 · 多设备共用' }}</p></div><button type="button" @click="exit">退出登录</button></div>
      <div class="account-panel__actions"><button type="button" @click="importFavorites">导入本机已有收藏</button><button v-if="account.pending" type="button" @click="flush">重试同步</button><button type="button" @click="changing=!changing">修改密码</button><button v-if="account.user.isAdmin" type="button" @click="adminOpen=!adminOpen">{{ adminOpen ? '收起管理' : '人员与邀请管理' }}</button></div>
      <p v-if="!account.user.isAdmin" class="account-privacy">此站点由 lxy 管理，超级管理员可查看你的云端收藏。</p>
      <AdminPanel v-if="account.user.isAdmin && adminOpen" />
      <form v-if="changing" class="account-form" @submit.prevent="changePassword"><label>当前密码<input v-model="currentPassword" type="password" autocomplete="current-password" required maxlength="128" /></label><label>新密码<input v-model="password" type="password" autocomplete="new-password" required minlength="6" maxlength="128" /></label><button class="account-primary" type="submit">保存新密码</button></form>
    </template>
    <template v-else>
      <h2>{{ invite ? '接受邀请，设置你的密码' : '登录，同步你的收藏' }}</h2><p>{{ invite ? '账号已由站主预留。设置密码后即可在不同设备登录。' : '仅限受邀账号。未登录时仍可使用本机收藏。' }}</p>
      <form class="account-form" @submit.prevent="submit">
        <label v-if="!invite">用户名<input v-model="username" autocomplete="username" required maxlength="32" autocapitalize="none" spellcheck="false" /></label>
        <label>{{ invite ? '设置密码（至少 6 个字符）' : '密码' }}<span class="account-password"><input v-model="password" :type="show?'text':'password'" :autocomplete="invite?'new-password':'current-password'" required :minlength="invite?6:1" maxlength="128" /><button type="button" :aria-pressed="show" @click="show=!show">{{ show?'隐藏':'显示' }}</button></span></label>
        <label v-if="invite" class="account-consent"><input v-model="visibilityAccepted" type="checkbox" required />我已了解：本站超级管理员 lxy 可以查看我保存的云端收藏。</label>
        <button class="account-primary" type="submit" :disabled="account.busy">{{ account.busy ? '请稍候…' : invite ? '设置密码并登录' : '登录' }}</button>
      </form>
    </template>
    <p v-if="account.error" class="account-error" role="alert">{{ account.error }}</p><p v-if="notice" role="status">{{ notice }}</p>
  </section>
</template>
