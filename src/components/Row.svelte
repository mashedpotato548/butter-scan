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
  <button class="row" class:danger {onclick}>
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
    gap: 16px;
    width: 100%;
    min-height: 62px;
    padding: 12px 0;
    text-align: left;
    border-bottom: 1px solid var(--rule);
    transition: opacity 0.2s;
  }
  button.row:active {
    opacity: 0.5;
  }
  .row:last-child {
    border-bottom: 0;
  }
  .ic {
    width: 40px;
    height: 40px;
    border-radius: 12px;
    background: var(--paper-2);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }
  .txt {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }
  .l {
    font-size: 16.5px;
    font-weight: 540;
  }
  .h {
    font-size: 13.5px;
    color: var(--ink-3);
  }
  .danger .l {
    color: var(--signal);
  }
  .danger .ic {
    color: var(--signal);
  }
  .chev {
    color: var(--ink-3);
    display: grid;
  }
</style>
