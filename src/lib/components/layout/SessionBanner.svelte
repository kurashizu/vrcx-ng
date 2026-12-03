<script>
	import { accountsLoaded, signedOutAccounts, signingIn, signInAll, accountLabel } from '$lib/stores/accounts.js';

	let dismissed = $state(false);
	const names = $derived($signedOutAccounts.map(accountLabel));
</script>

{#if $accountsLoaded && $signedOutAccounts.length && !dismissed}
	<div class="banner" role="alert">
		<div class="text">
			<b>{$signedOutAccounts.length} account{$signedOutAccounts.length > 1 ? 's' : ''} signed out</b>
			<span class="muted small">
				VRChat ends sessions when the server's IP changes. Sign in again and enter the verification code.
				<span class="faint">({names.slice(0, 4).join(', ')}{names.length > 4 ? ` +${names.length - 4}` : ''})</span>
			</span>
		</div>
		<button class="btn primary sm" onclick={signInAll} disabled={$signingIn}>{$signingIn ? 'Signing in…' : 'Sign in all'}</button>
		<button class="btn ghost sm" onclick={() => (dismissed = true)} disabled={$signingIn}>Later</button>
	</div>
{/if}

<style>
	.banner {
		position: fixed;
		top: 10px;
		left: 50%;
		transform: translateX(-50%);
		z-index: 60;
		display: flex;
		align-items: center;
		gap: 12px;
		max-width: min(720px, calc(100vw - 24px));
		padding: 10px 14px;
		border-radius: 10px;
		background: var(--bg-2, #1d2029);
		border: 1px solid var(--warn);
		box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
	}
	.text {
		display: grid;
		gap: 2px;
		min-width: 0;
	}
</style>
