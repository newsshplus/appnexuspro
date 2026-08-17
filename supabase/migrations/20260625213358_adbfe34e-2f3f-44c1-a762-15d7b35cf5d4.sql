UPDATE public.magento_competitor_prices
SET competitor_url = 'https://www.google.com/search?tbm=shop&q=' || replace(replace(competitor_name, ' — ', ' '), ' ', '+')
WHERE competitor_url LIKE '%/search?ibp=oshop%';