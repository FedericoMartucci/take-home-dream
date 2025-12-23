import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
import type {
  GenerateLayoutRequest,
  GenerateLayoutResponse,
  LayoutDraft,
  RepairLayoutResponse,
  ScoreLayoutResponse,
  ValidateLayoutResponse
} from "@dream/shared";

const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export const layoutApi = createApi({
  reducerPath: "layoutApi",
  baseQuery: fetchBaseQuery({ baseUrl }),
  endpoints: (builder) => ({
    getSample: builder.query<GenerateLayoutRequest, void>({
      query: () => "/sample"
    }),
    generateLayout: builder.mutation<GenerateLayoutResponse, GenerateLayoutRequest>({
      query: (body) => ({
        url: "/layout/generate",
        method: "POST",
        body
      })
    }),
    validateLayout: builder.mutation<ValidateLayoutResponse, { layout: LayoutDraft }>({
      query: (body) => ({
        url: "/layout/validate",
        method: "POST",
        body
      })
    }),
    scoreLayout: builder.mutation<ScoreLayoutResponse, { layout: LayoutDraft }>({
      query: (body) => ({
        url: "/layout/score",
        method: "POST",
        body
      })
    }),
    repairLayout: builder.mutation<RepairLayoutResponse, { layout: LayoutDraft }>({
      query: (body) => ({
        url: "/layout/repair",
        method: "POST",
        body
      })
    })
  })
});

export const {
  useGetSampleQuery,
  useGenerateLayoutMutation,
  useValidateLayoutMutation,
  useScoreLayoutMutation,
  useRepairLayoutMutation
} = layoutApi;
