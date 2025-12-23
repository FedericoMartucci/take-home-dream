import { configureStore } from "@reduxjs/toolkit";
import { layoutApi } from "./layoutApi";
import { layoutSlice } from "./layoutSlice";
import { TypedUseSelectorHook, useDispatch, useSelector } from "react-redux";

export const store = configureStore({
  reducer: {
    [layoutApi.reducerPath]: layoutApi.reducer,
    layout: layoutSlice.reducer
  },
  middleware: (getDefault) => getDefault().concat(layoutApi.middleware)
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export const useAppDispatch = () => useDispatch<AppDispatch>();
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
