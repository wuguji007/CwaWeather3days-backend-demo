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
 * 取得新竹天氣預報
 * CWA 氣象資料開放平臺 API
 * 使用「一般天氣預報-今明 36 小時天氣預報」資料集
 */
const getCityWeather = async (req, res) => {
  try {
    // 檢查是否有設定 API Key
    if (!CWA_API_KEY) {
      return res.status(500).json({
        error: "伺服器設定錯誤",
        message: "請在 .env 檔案中設定 CWA_API_KEY",
      });
    }

    const city = req.params.LocationName ? decodeURIComponent(req.params.LocationName) : null;
    // 呼叫 CWA API - 臺灣各縣市鄉鎮未來3天天氣預報
    // API 文件: https://opendata.cwa.gov.tw/dist/opendata-swagger.html
    const response = await axios.get(
      `${CWA_API_BASE_URL}/v1/rest/datastore/F-D0047-089`,
      {
        params: {
          Authorization: CWA_API_KEY,
          locationName: city,
        },
      }
    );

    // 取得臺灣各縣市鄉鎮的天氣資料 locationData
    const locationData = response.data.records.Locations.Location[0];
    

    if (!locationData) {
      return res.status(404).json({
        error: "查無資料",
        message: `無法取得「${city}」的天氣資料，請確認縣市名稱是否正確 (例如：臺北市、新竹市、屏東縣)。`,
      });
    } else {
      console.log(`[Debug] 成功取得「${locationData.locationName}」的原始資料物件`);
    }

    // 整理天氣資料 weatherData
    const weatherData = {
      city: locationData.locationName,
      updateTime: response.data.records.datasetDescription,
      forecasts: [],
    };

    // 解析天氣要素
    const weatherElements = locationData.weatherElement;
    const timeCount = weatherElements[0].time.length;

    for (let i = 0; i < timeCount; i++) {
      const forecast = {
        startTime: weatherElements[0].time[i].startTime,
        endTime: weatherElements[0].time[i].endTime,
        weather: "",
        rain: "",
        minTemp: "",
        averageTemp: "",
        comfort: "",
        windSpeed: "",
        humidity: "",
      };

      weatherElements.forEach((element) => {
        const value = element.time[i].parameter;
        switch (element.elementName) {
          case "天氣現象": // 天氣現象
            forecast.weather = value.ElementValue.Weather;
            break;
          case "小時降雨機率": // 降雨機率
            forecast.rain = value.ElementValue.ProbabilityOfPrecipitation + "%";
            break;
          case "露點溫度": // 露點溫度
            forecast.minTemp = value.ElementValue.DewPoint + "°C";
            break; 
          case "溫度": // 平均溫度
            forecast.averageTemp = value.ElementValue.Temperature + "°C";
            break;
          case "舒適度指數": // 舒適度
            forecast.comfort = value.ElementValue.ComfortIndexDescription;
            break;
          case "風速": // 風速
            forecast.windSpeed = value.ElementValue.WindSpeed;
            break;
          case "相對濕度": // 相對濕度
            forecast.humidity = value.ElementValue.RelativeHumidity + "%";
            break;
          default:
            break;
        }
      });

      weatherData.forecasts.push(forecast);
    }

    console.log(weatherData.forecasts);
    console.log(`[Debug] 資料整理完成，共 ${weatherData.forecasts.length} 筆預報`);


    res.json({
      success: true,
      data: weatherData,
    });
  } catch (error) {
    console.error("取得天氣資料失敗:", error.message);

    if (error.response) {
      // API 回應錯誤
      return res.status(error.response.status).json({
        error: "CWA API 錯誤",
        message: error.response.data.message || "無法取得天氣資料",
        details: error.response.data,
      });
    }

    // 其他錯誤
    res.status(500).json({
      error: "伺服器錯誤",
      message: "無法取得天氣資料，請稍後再試",
    });
  }
};

// Routes
app.get("/", (req, res) => {
  res.json({
    message: "歡迎使用 CWA 天氣預報 API",
    usage: "GET /api/weather/:city",
    examples: [
      "/api/weather/臺北市",
      "/api/weather/新竹市",
      "/api/weather/高雄市",
      "/api/weather/花蓮縣"
    ],
    endpoints: {
      city: "/api/weather/:city",
      health: "/api/health",
    },
  });
});

app.get("/api/health", (req, res) => {
  res.json({ status: "OK", timestamp: new Date().toISOString() });
});

// 取得天氣預報
app.get("/api/weather/:city", getCityWeather);

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({
    error: "伺服器錯誤",
    message: err.message,
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    error: "找不到此路徑",
  });
});

app.listen(PORT, () => {
  console.log(`🚀 伺服器運行已運作`);
  console.log(`📍 環境: ${process.env.NODE_ENV || "development"}`);
});
