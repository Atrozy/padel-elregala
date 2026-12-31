import { Alert as NativeAlert, Platform, type AlertButton } from 'react-native';

/**
 * Message boxes. In a browser the phone's own boxes are used: OK does what the last button that is not
 * "Cancel" would do.
 */
export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[]): void {
    if (Platform.OS !== 'web') return NativeAlert.alert(title, message, buttons);
    const text = message ? `${title}\n\n${message}` : title;
    const cancel = buttons?.find((b) => b.style === 'cancel');
    const actions = (buttons ?? []).filter((b) => b !== cancel);
    const go = actions[actions.length - 1];
    if (!cancel && actions.length <= 1) {
      window.alert(text);
      go?.onPress?.();
    } else if (window.confirm(text)) go?.onPress?.();
    else cancel?.onPress?.();
  },
};
