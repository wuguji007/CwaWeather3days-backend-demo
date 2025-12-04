require("dotenv").config();
const express = require("express");
const cors = require("cors");
const axios = require("axios");

const app = express();
const PORT = process.env.PORT || 3000;

// CWA API 設定
const CWA_API_BASE_URL = "https://opendata.cwa.gov.tw/api";
const CWA_API_KEY = process.env.CWA_API_KEY;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

/**
 * 格式化時間字串 (例如將 "2025-12-04T12:00:00+08:00" 轉為更易讀的格式)
 */
const formatTime = (timeString) => {
  const date = new Date(timeString);
  return date.toLocaleString("zh-TW", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
};

/**
 * 取得指定縣市天氣預報
 * 資料來源: 臺灣各鄉鎮市區預報資料-臺灣各鄉鎮市區未來3天(逐3小時) (F-D0047-089)
 */
const getCityWeather = async (req, res) => {
  try {
    // 1. 檢查 API Key
    if (!CWA_API_KEY) {
      console.error("錯誤: 未設定 CWA_API_KEY");
      return res.status(500).json({
        success: false,
        error: "伺服器設定錯誤",
        message: "API Key Missing",
      });
    }

    // 2. 取得使用者請求的縣市名稱
    const requestCity = req.params.locationName ? decodeURIComponent(req.params.locationName) : null;
    
    if (!requestCity) {
        return res.status(400).json({ success: false, message: "請提供縣市名稱" });
    }

    console.log(`[Info] 正在查詢: ${requestCity}`);

    // 3. 呼叫 CWA API
    // 雖然 API 可以透過 locationName 參數過濾，但為了保險起見 (有時 API 會回傳全部)，我們在後端也會做一次篩選
    const response = await axios.get(
      `${CWA_API_BASE_URL}/v1/rest/datastore/F-D0047-089`,
      {
        params: {
          Authorization: CWA_API_KEY,
          format: "JSON",
          // locationName: requestCity, // 可以選擇加上此參數讓 API 端先過濾，或者不加取得全部再過濾
        },
      }
    );

    // 4. 解析回傳資料結構
    const locationsList = response.data.records.Locations[0].Location;

    // 5. 在資料中搜尋對應的縣市
    const targetLocation = locationsList.find(item => item.LocationName === requestCity);

    if (!targetLocation) {
      return res.status(404).json({
        success: false,
        error: "查無資料",
        message: `找不到「${requestCity}」的氣象資料，請確認名稱是否正確 (例如: 臺北市、新竹市、屏東縣)。`,
      });
    }

    // 6. 整理並重組資料
    // 先定義我們要抓取的時間區段基礎 (通常以第一個天氣要素的時間序列為準)
    const timeSlots = targetLocation.WeatherElement[0].Time; 
    
    // 建立一個空的預報陣列
    const forecasts = timeSlots.map((timeSlot, index) => {
        return {
            startTime: timeSlot.StartTime, // 保留原始格式方便前端處理
            endTime: timeSlot.EndTime,
            displayStartTime: formatTime(timeSlot.StartTime),
            displayEndTime: formatTime(timeSlot.EndTime),
            // 以下欄位先給預設值，稍後填入
            weather: "未知",
            weatherCode: "",
            rain: "0%",
            temperature: "",     // 溫度
            dewPoint: "",        // 露點溫度 
            apparentTemp: "",    // 體感溫度
            comfort: "",         // 舒適度
            windSpeed: "",       // 風速
            humidity: ""         // 相對濕度
        };
    });

    // 7. 遍歷 WeatherElement 填入數值
    // JSON 結構: WeatherElement -> Time[i] -> ElementValue[0] -> <ValueName>
    targetLocation.WeatherElement.forEach((el) => {
        const elementName = el.ElementName;
        
        // 確保資料長度一致，避免 index out of bound
        el.Time.forEach((timeData, i) => {
            if (i >= forecasts.length) return;

            const val = timeData.ElementValue[0]; // 注意：ElementValue 是一個陣列，取第 0 個

            switch (elementName) {
                case "天氣現象":
                    forecasts[i].weather = val.Weather;
                    forecasts[i].weatherCode = val.WeatherCode;
                    break;
                case "3小時降雨機率": 
                    forecasts[i].rain = val.ProbabilityOfPrecipitation + "%";
                    break;
                case "溫度":
                    forecasts[i].temperature = val.Temperature + "°C";
                    break;
                case "露點溫度":
                    forecasts[i].dewPoint = val.DewPoint + "°C";
                    break;
                case "體感溫度": 
                    forecasts[i].apparentTemp = val.ApparentTemperature + "°C";
                    break;
                case "舒適度指數":
                    forecasts[i].comfort = val.ComfortIndexDescription;
                    break;
                case "風速":
                    // 組合風速描述，例如 "3級"
                    forecasts[i].windSpeed = val.BeaufortScale ? `${val.BeaufortScale} 級` : val.WindSpeed;
                    break;
                case "相對濕度":
                    forecasts[i].humidity = val.RelativeHumidity + "%";
                    break;
                default:
                    // 其他不需要的欄位 (如風向、天氣預報綜合描述) 略過
                    break;
            }
        });
    });

    // 8. 回傳成功結果
    res.json({
      success: true,
      data: {
        city: targetLocation.LocationName,
        geocode: targetLocation.Geocode,
        lat: targetLocation.Latitude,
        lon: targetLocation.Longitude,
        datasetDescription: response.data.records.Locations[0].DatasetDescription,
        forecasts: forecasts,
      },
    });

  } catch (error) {
    console.error("取得天氣資料失敗:", error.message);
    
    // 處理 Axios 錯誤
    if (error.response) {
      return res.status(error.response.status).json({
        success: false,
        error: "CWA API Error",
        message: error.response.data.message || "氣象局 API 回應錯誤",
      });
    }

    res.status(500).json({
      success: false,
      error: "Server Error",
      message: "無法取得天氣資料，請稍後再試",
    });
  }
};

// Routes
app.get("/", (req, res) => {
  res.json({
    message: "歡迎使用 CWA 天氣預報 API Service",
    usage: "/api/weather/:locationName",
    examples: [
      "/api/weather/臺北市",
      "/api/weather/新竹市",
      "/api/weather/高雄市",
      "/api/weather/連江縣"
    ]
  });
});

app.get("/api/health", (req, res) => {
  res.json({ status: "OK", timestamp: new Date().toISOString() });
});

// 修正路由設定: 使用 :locationName 作為動態參數
app.get("/api/weather/:locationName", getCityWeather);

// Error handling
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({
    success: false,
    error: "Internal Server Error",
    message: err.message,
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: "Not Found",
    message: "找不到此 API 路徑",
  });
});

app.listen(PORT, () => {
  console.log(`----------------------------------------`);
  console.log(`🚀 伺服器已啟動: http://localhost:${PORT}`);
  console.log(`📍 環境: ${process.env.NODE_ENV || "development"}`);
  console.log(`🔑 API Key 狀態: ${CWA_API_KEY ? "已設定" : "⚠️ 未設定 (請檢查 .env)"}`);
  console.log(`----------------------------------------`);
});