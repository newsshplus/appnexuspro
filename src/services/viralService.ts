import { supabase } from "@/integrations/supabase/client";
import type { ViralUserSettings, ViralVideo, TopicIdea, VideoIdea, VideoScript, GeneratedAssets } from "@/types/viral";

export async function analyzeTrendingVideos(settings: ViralUserSettings): Promise<ViralVideo[]> {
  const { data, error } = await supabase.functions.invoke("viral-generate", {
    body: {
      action: "analyzeTrending",
      settings,
    },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data?.result || [];
}

export async function generateTopicIdeas(video: ViralVideo, settings: ViralUserSettings): Promise<TopicIdea[]> {
  const { data, error } = await supabase.functions.invoke("viral-generate", {
    body: {
      action: "generateTopics",
      video,
      settings,
    },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data?.result || [];
}

export async function generateVideoIdeas(topic: TopicIdea, settings: ViralUserSettings): Promise<VideoIdea[]> {
  const { data, error } = await supabase.functions.invoke("viral-generate", {
    body: {
      action: "generateIdeas",
      topic,
      settings,
    },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data?.result || [];
}

export async function generateScript(idea: VideoIdea, duration: string, settings: ViralUserSettings): Promise<VideoScript> {
  const { data, error } = await supabase.functions.invoke("viral-generate", {
    body: {
      action: "generateScript",
      idea,
      duration,
      settings,
    },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data?.result;
}

export async function generateAssets(script: VideoScript, settings: ViralUserSettings): Promise<GeneratedAssets> {
  const { data, error } = await supabase.functions.invoke("viral-generate", {
    body: {
      action: "generateAssets",
      script,
      settings,
    },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data?.result;
}
