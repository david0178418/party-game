import type { PublicBoard } from './board.ts';
import { isRecord } from './js/validation.ts';

const RECEIVER_APP = '84912283';
const DASHBOARD_NAMESPACE = 'urn:x-cast:com.madmod.dashcast';

const errorMessage = function (error: unknown): string {
	return String((isRecord(error) ? error['message'] : undefined) ?? error);
};

export const castOutput = function (status: (text: string) => void, stopped: (value: boolean) => void) {
	let context: cast.framework.CastContext | null = null;
	let session: cast.framework.CastSession | null = null;
	let latest: { key: string; board: PublicBoard } | null = null;
	let sent = '';
	let sending = false;

	const sync = async function () {
		if (sending || !session || !latest) return;
		sending = true;
		try {
			while (session && latest && latest.key !== sent) {
				const active: cast.framework.CastSession = session;
				const { key, board } = latest;
				const url = new URL('display.html', location.href);
				url.hash = encodeURIComponent(JSON.stringify(board));
				await active.sendMessage(DASHBOARD_NAMESPACE, {
					url: url.href, force: false, reload: false, reload_time: 0,
				});
				if (session !== active) continue;
				sent = key;
				status('Public board sent to ' + active.getCastDevice().friendlyName + '.');
			}
		} catch (error) {
			status('Cast update failed: ' + errorMessage(error) + '. Tap Cast public board to retry.');
		} finally {
			sending = false;
		}
	};

	const updateSession = function () {
		if (!context) return;
		const next = context.getCurrentSession();
		if (next === session) return;
		session = next;
		sent = '';
		stopped(!next);
		status(next ? 'Sending the public board…' : 'Casting stopped.');
		void sync();
	};

	if (!window.isSecureContext) {
		status('Open the game over HTTPS to cast from this phone.');
	} else {
		window.__onGCastApiAvailable = function (available) {
			const framework = window.cast?.framework;
			if (!available || !framework) {
				status('Google Cast is unavailable in this browser.');
				return;
			}
			context = framework.CastContext.getInstance();
			context.setOptions({
				receiverApplicationId: RECEIVER_APP,
				autoJoinPolicy: chrome.cast.AutoJoinPolicy.PAGE_SCOPED,
			});
			context.addEventListener(framework.CastContextEventType.SESSION_STATE_CHANGED, updateSession);
			status('Choose a display on the same Wi-Fi.');
		};
		const sdk = document.createElement('script');
		sdk.src = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
		sdk.onerror = function () { status('The Google Cast SDK could not load.'); };
		document.head.append(sdk);
	}
	return {
		async connect() {
			if (!context) {
				status('Google Cast is unavailable. Use the HTTPS link in Android Chrome and allow local-network access if prompted.');
				return;
			}
			try {
				if (!session) await context.requestSession();
				updateSession();
				if (session) { sent = ''; await sync(); }
			} catch (error) {
				status('Cast session did not start: ' + errorMessage(error));
			}
		},
		send(board: PublicBoard) {
			latest = { key: JSON.stringify(board), board };
			void sync();
		},
		stop(forgetBoard = false) {
			if (forgetBoard) latest = null;
			if (session) context?.endCurrentSession(true);
		},
	};
};
