import '@/global.css';
import '@/services/usageBackgroundTask';

import { Stack, router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { LogBox, Platform, useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ErrorState, LoadingState } from '@/components/ui/Screen';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { PlannerProvider, usePlanner } from '@/contexts/PlannerContext';
import { ScreenTimeProvider } from '@/contexts/ScreenTimeContext';
import { LoginScreen } from '@/screens/LoginScreen';
import { MARK_DONE_ACTION } from '@/services/NotificationManager';
import { notificationTaskId } from '@/utils/reminders';

// NativeWind wraps every core component, which touches React Native's deprecated ImageBackground export.
LogBox.ignoreLogs(['ImageBackground is deprecated']);
SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ duration: 300, fade: true });

function RootNavigator() {
  const { ready, error, tasks, setStatus } = usePlanner();
  const handled = useRef(new Set<string>());
  const latest = useRef({ tasks, setStatus });
  useEffect(() => { latest.current = { tasks, setStatus }; }, [tasks, setStatus]);

  useEffect(() => {
    if (!ready || error || Platform.OS === 'web') return;
    let active = true;
    const redirect = (response: Notifications.NotificationResponse | null) => {
      if (!active || !response) return;
      const { actionIdentifier } = response;
      if (actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER && actionIdentifier !== MARK_DONE_ACTION) return;
      const identifier = response.notification.request.identifier;
      const id = notificationTaskId(response.notification.request.content.data?.taskId);
      if (id === null || handled.current.has(`${identifier}:${actionIdentifier}`)) return;
      handled.current.add(`${identifier}:${actionIdentifier}`);
      void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
      void Notifications.dismissNotificationAsync(identifier).catch(() => undefined);
      const task = latest.current.tasks.find((item) => item.id === id);
      if (actionIdentifier === MARK_DONE_ACTION) {
        if (task?.status === 'pending' || task?.status === 'missed') void latest.current.setStatus(id, 'completed').catch(() => undefined);
        return;
      }
      router.push(task?.goalId ? `/goals/${task.goalId}` : `/task/${id}`);
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(redirect);
    void Notifications.getLastNotificationResponseAsync().then(redirect).catch(() => undefined);
    return () => { active = false; subscription.remove(); };
  }, [ready, error]);

  useEffect(() => {
    if (ready) {
      void SplashScreen.hideAsync();
    }
  }, [ready]);

  if (!ready) return <LoadingState label="Preparing Dayflow AI" />;
  if (error) return <ErrorState message={error} />;

  return (
    <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="task/new" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="task/[id]" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="review" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="goals/[id]" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="ai/plan" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="categories" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="screentime/categories" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="screentime/app/[pkg]" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="assistant" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="money/upload" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="money/transactions" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="money/accounts" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="money/category" options={{ animation: 'slide_from_right' }} />
    </Stack>
  );
}

function AuthenticatedApp() {
  const { ready, session } = useAuth();

  useEffect(() => {
    if (ready && !session) {
      void SplashScreen.hideAsync();
    }
  }, [ready, session]);

  if (!ready) return <LoadingState label="Checking session" />;
  if (!session) return <LoginScreen />;

  return (
    <PlannerProvider key={session.user.id}>
      <ScreenTimeProvider>
        <RootNavigator />
      </ScreenTimeProvider>
    </PlannerProvider>
  );
}

export default function RootLayout() {
  const scheme = useColorScheme();

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <AuthProvider>
        <AuthenticatedApp />
      </AuthProvider>
    </GestureHandlerRootView>
  );
}
