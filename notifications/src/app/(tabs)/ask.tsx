import { Redirect } from 'expo-router';

/** Placeholder route for the centre tab; pressing the tab opens the assistant modal instead. */
export default function AskTab() {
  return <Redirect href="/assistant" />;
}
