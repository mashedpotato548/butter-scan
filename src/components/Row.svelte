<script lang="ts">
  import type { Snippet } from 'svelte'
  import Icon from './Icon.svelte'
  let {
    label,
    hint = '',
    icon = '',
    onclick,
    children,
    danger = false,
    chevron = false,
  }: { label: string; hint?: string; icon?: string; onclick?: () => void; children?: Snippet; danger?: boolean; chevron?: boolean } = $props()
</script>

{#if onclick}
  <button class="row press" class:danger {onclick}>
    {#if icon}<span class="ic"><Icon name={icon} size={22} /></span>{/if}
    <span class="txt"><span class="l">{label}</span>{#if hint}<span class="h">{hint}</span>{/if}</span>
    {#if children}{@render children()}{/if}
    {#if chevron}<span class="chev"><Icon name="chevron" size={18} /></span>{/if}
  </button>
{:else}
  <div class="row" class:danger>
    {#if icon}<span class="ic"><Icon name={icon} size={22} /></span>{/if}
    <span class="txt"><span class="l">{label}</span>{#if hint}<span class="h">{hint}</span>{/if}</span>
    {#if children}{@render children()}{/if}
  </div>
{/if}

<style>
  .row {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    min-height: 58px;
    padding: 10px 0;
    text-align: left;
    border-bottom: 1px solid var(--line);
  }
  .row:last-child {
    border-bottom: 0;
  }
  .ic {
    color: var(--ink-2);
    display: grid;
  }
  .txt {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .l {
    font-size: 15.5px;
  }
  .h {
    font-size: 13px;
    color: var(--ink-3);
  }
  .danger,
  .danger .ic {
    color: var(--danger);
  }
  .chev {
    color: var(--ink-3);
    display: grid;
  }
</style>
