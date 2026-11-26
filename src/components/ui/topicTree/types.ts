/** Same tree contract as the topic filters in Mneuma. */
export interface TopicNode {
  id: string;
  label: string;
  aliases?: string[];
  level: 'specialty' | 'theme' | 'subfocus';
  count?: number;
  children?: TopicNode[];
}
