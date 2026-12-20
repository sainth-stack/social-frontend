import '@/global.css';
import '@/services/usageBackgroundTask';

import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ErrorState, LoadingState } from '@/components/ui/Screen';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { PlannerProvider, usePlanner } from '@/contexts/PlannerContext';
import { ScreenTimeProvider } from '@/contexts/ScreenTimeContext';
import { LoginScreen } from '@/screens/LoginScreen';

SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { ready, error } = usePlanner();
  const scheme = useColorScheme();

  useEffect(() => {
    if (ready) {
      void SplashScreen.hideAsync();
    }
  }, [ready]);

  if (!ready) return <LoadingState label="Preparing Dayflow" />;
  if (error) return <ErrorState message={error} />;

  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="task/new" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="task/[id]" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="review" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="categories" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="screentime/categories" options={{ animation: 'slide_from_right' }} />
      </Stack>
    </>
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
    <PlannerProvider>
      <ScreenTimeProvider>
        <RootNavigator />
      </ScreenTimeProvider>
    </PlannerProvider>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AuthProvider>
        <AuthenticatedApp />
      </AuthProvider>
    </GestureHandlerRootView>
  );
}
