import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';

import { debugLog, type LogEntry } from '../lib/debugLog';
import { useThemeColors } from '../theme/colors';

/** Local-time display of an ISO timestamp (rule: view formats UTC → local). */
function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })}`;
}

/** One-line rendering of an entry's optional details payload. */
function formatDetails(details?: LogEntry['details']): string | null {
  if (!details) return null;
  const parts = Object.keys(details)
    .sort()
    .map((k) => `${k}=${details[k]}`);
  return parts.length ? parts.join('  ') : null;
}

/**
 * Debug logs viewer (Settings → App logs). Renders the durable {@link debugLog}
 * store newest-first with a Clear action and an empty state. Reads via
 * `readPersisted()` so pre-crash entries from earlier launches show up too, and
 * re-reads on focus so entries emitted elsewhere in the app appear on return.
 */
export function LogsScreen() {
  const colors = useThemeColors();
  const [entries, setEntries] = useState<LogEntry[]>([]);

  const refresh = useCallback(() => {
    // Durable store, newest first (falls back to the in-memory buffer).
    setEntries(debugLog.readPersisted());
  }, []);

  useFocusEffect(refresh);

  const confirmClear = () =>
    Alert.alert('Clear logs?', 'This removes all debug log entries on this device.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: () => {
          debugLog.clear();
          refresh();
        },
      },
    ]);

  return (
    <View className="flex-1 bg-background">
      <View className="flex-row items-center justify-between border-b border-border-subtle bg-card px-4 py-3">
        <Text className="text-sm text-muted-foreground">
          {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
        </Text>
        <View className="flex-row items-center">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh logs"
            onPress={refresh}
            className="mr-4 flex-row items-center active:opacity-60"
          >
            <Ionicons name="refresh-outline" size={18} color={colors.primary} />
            <Text className="ml-1 text-sm font-semibold text-primary">Refresh</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear logs"
            onPress={confirmClear}
            disabled={entries.length === 0}
            className="flex-row items-center active:opacity-60"
          >
            <Ionicons name="trash-outline" size={18} color={entries.length === 0 ? colors.subtleForeground : colors.destructive} />
            <Text
              className={`ml-1 text-sm font-semibold ${entries.length === 0 ? 'text-subtle-foreground' : 'text-destructive'}`}
            >
              Clear
            </Text>
          </Pressable>
        </View>
      </View>

      {entries.length === 0 ? (
        <View className="flex-1 items-center justify-center px-8">
          <Ionicons name="document-text-outline" size={40} color={colors.subtleForeground} />
          <Text className="mt-3 text-center text-base text-subtle-foreground">No logs yet</Text>
          <Text className="mt-1 text-center text-sm text-subtle-foreground">
            App activity (sync, sign-in, API errors) will appear here.
          </Text>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 32 }}>
          {entries.map((entry, index) => {
            const details = formatDetails(entry.details);
            return (
              <View key={`${entry.ts}-${index}`} className="border-b border-border-subtle bg-card px-4 py-2">
                <View className="flex-row items-center justify-between">
                  <Text className="text-xs font-semibold uppercase tracking-wide text-primary">{entry.cat}</Text>
                  <Text className="text-xs text-subtle-foreground">{formatTime(entry.ts)}</Text>
                </View>
                <Text className="mt-1 text-sm text-foreground">{entry.msg}</Text>
                {details ? (
                  <Text className="mt-0.5 font-mono text-xs text-muted-foreground">{details}</Text>
                ) : null}
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}
